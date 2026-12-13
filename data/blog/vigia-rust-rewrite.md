---
title: 'Rewriting Vigia in Rust: a video wall that fits in 70 MB'
date: '2026-12-13T15:00:00Z'
summary: 'I rewrote Vigia, my macOS security-camera dashboard, in Rust and memory dropped to about a tenth; here is what drives memory in a video wall and how the design keeps it bounded.'
description: 'I rewrote Vigia, my macOS security-camera dashboard, in Rust and memory dropped to about a tenth; here is what drives memory in a video wall and how the design keeps it bounded.'
tags: ['rust', 'macos', 'performance']
---

Vigia is a dashboard for IP security cameras on macOS. You add your cameras, build a wall of tiles, and leave it open. Often it stays open all day, on a machine that is also doing real work.

I rewrote it in Rust. It now sits at about 70 MB resident (`ps -o rss`), roughly a tenth of the previous version. This post is about why that number matters for this kind of app and what actually produced it.

## Why memory matters when the window never closes

Most apps get closed. Their memory cost is paid for an hour and then returned. A monitoring dashboard is the opposite: it is the thing you never quit, so its footprint is permanent.

Anything that grows slowly turns into a problem at that timescale. A leak of a few frames per minute is invisible in a demo and obvious on day three. And the machine it runs on is usually shared with a browser, an editor and a call.

So the goal was not "fast". It was "flat, and small". Bounded by design, not by luck.

## What drives memory in a video wall

Three things, in my experience:

- **Decoded frames.** A 1080p frame in 4:2:0 is about 3 MB. A 4K one is about 12 MB. Anything that keeps a queue of them multiplies fast.
- **Buffers between stages.** Network, demux, decode, render. If each stage can queue without a limit, the slowest one decides how much you hold.
- **Per-camera streams.** Eight tiles showing eight cameras is eight sessions. Eight tiles showing the same camera should not be eight sessions.

Each has a corresponding rule in the code.

## One slot per stream, not a queue

The decoder does not push frames into a channel. It writes into a slot that holds exactly one frame, and the renderer reads whatever is latest:

```rust
pub struct FrameSlot {
    frame: Mutex<Option<Frame>>,
    status: Mutex<Status>,
    tx: watch::Sender<u64>,
}

pub fn publish(&self, buf: CFRetained<CVPixelBuffer>) {
    *self.frame.lock().unwrap() = Some(Frame(buf));
    self.tx.send_modify(|g| *g += 1);
}
```

Publishing replaces the previous frame, which drops it. The `watch` channel only carries a generation counter, so the UI is told "something changed" without a backlog of frames to catch up on.

If the UI is slow, you skip frames. For a live camera that is the right behavior: nobody wants to watch a delayed backlog. And the worst case per camera is one decoded frame, always.

## Share streams between tiles

Streams are deduplicated by URL and credentials. A global hub holds weak references:

```rust
static HUB: LazyLock<Mutex<HashMap<StreamSpec, Weak<Stream>>>> = LazyLock::new(Default::default);

pub fn open(spec: StreamSpec) -> Arc<Stream> {
    let mut hub = HUB.lock().unwrap();
    hub.retain(|_, w| w.strong_count() > 0);
    if let Some(s) = hub.get(&spec).and_then(Weak::upgrade) {
        return s;
    }
    // ... spawn the task, store a Weak, return the Arc
}
```

Two tiles on the same camera get the same `Arc<Stream>`. When the last tile goes away, the `Arc` drops, and `Drop for Stream` aborts the network task. No explicit "close camera" bookkeeping. Ownership decides the lifetime.

There is also a quality choice. Cameras expose a main stream and a sub stream, and the grid defaults to the sub stream. The main stream is opened for the full-screen view. A wall of tiles has no reason to decode 4K that gets drawn into a small rectangle.

## Hardware decode, and no copy to the CPU

Decoding goes through VideoToolbox, via `objc2-video-toolbox`. The RTSP side is the `retina` crate, which hands me H.264 or H.265 access units. I build a format description from the SPS/PPS (plus VPS for H.265) and create a decompression session:

```rust
let fmt = CFNumber::new_i32(kCVPixelFormatType_420YpCbCr8BiPlanarFullRange as i32);
// plus: Metal compatibility = true, IOSurface properties = {}
```

The output attributes ask for a bi-planar YUV pixel buffer that is Metal-compatible and IOSurface-backed. That matters for memory: the decoded frame lives in GPU-shareable memory, and the UI draws it as a surface directly. I never convert to RGB on the CPU, and I never copy pixels into a Rust-owned `Vec<u8>`.

The decode callback just retains the `CVPixelBuffer` and publishes it to the slot. The previous buffer is released when it is replaced.

## Failure handling that does not leak

Cameras drop. Wi-Fi goes away. A reconnect loop is where long-running apps usually start accumulating state, so I kept it small:

```rust
let mut backoff = Duration::from_secs(1);
loop {
    slot.set_status(Status::Connecting);
    match play(&spec, &slot).await {
        Ok(()) => backoff = Duration::from_secs(1),
        Err(e) => slot.set_status(Status::Error(format!("{e:#}"))),
    }
    tokio::time::sleep(backoff).await;
    backoff = (backoff * 2).min(Duration::from_secs(15));
}
```

Each attempt builds a fresh session and decoder, and the old ones drop at the end of `play`. There is a 10 second read timeout so a silent camera does not hold a session open forever. And the tokio runtime is capped at two worker threads, because the work is waiting on sockets, not computing.

## The LAN side

Adding cameras should not mean typing IPs. Discovery sends the Dahua `DHDiscover.search` packet (Intelbras cameras speak this) to the multicast group and to broadcast, and in parallel sends a WS-Discovery probe for ONVIF devices. Both run under one timeout window and report results over a channel.

For motion events I use the Intelbras/Dahua HTTP event API. Events are filtered for noise, rate-limited per camera and event code (15 seconds), saved with a snapshot thumbnail, and appended to a JSONL file.

Passwords go to the macOS Keychain through `security-framework`. Cameras and dashboards are plain JSON in the app data dir, written to a temp file and renamed, so a crash cannot leave a half-written config. The `Store` struct has the passwords marked `#[serde(skip)]`, so they cannot end up in the JSON by accident.

## What was harder in Rust

The VideoToolbox bindings. They are thin wrappers over C APIs, so the code is mostly `unsafe` with out-pointers and status codes. I wrote `decoder.rs` carefully and kept all of it in one file, so the rest of the app never touches a raw pointer. The callback receives a refcon that points at a boxed `Arc<FrameSlot>`, which has to outlive the session. Getting that ownership right was the real work.

The second one was threading. VideoToolbox calls back on its own thread, tokio runs on another, and the UI has its own. `CVPixelBuffer` is not `Send`, so I wrapped it and wrote the `unsafe impl Send` myself, after checking that the buffer is only retained and released, never mutated.

The UI toolkit was also a moving target. I used `gpui-kit`, and view code is more verbose than I would like. The zoom and pan math in `VideoView` is longer than it should be.

## What I would do again

- Latest-frame slots instead of queues. It removes a whole class of memory problems for a live feed.
- Weak references plus `Drop` for resource lifetime. Fewer explicit close paths means fewer leaks.
- Hardware decode with GPU-backed buffers, so frames never become CPU memory.
- A small release profile (`lto = "thin"`, `codegen-units = 4`) as a middle ground between build time and binary size.

The result is a release binary of about 30 MB, shipped as a 12 MB DMG. It runs on Apple Silicon, macOS 13 and up.

I did not get to 70 MB by micro-optimizing. I got there by deciding what is allowed to hold memory, and making everything else impossible to hold. Rust made those decisions easy to enforce.

You can download Vigia at [vigia.matheus-silva.com](https://vigia.matheus-silva.com).
