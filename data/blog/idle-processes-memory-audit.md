---
title: 'What was eating my Mac memory: rewrite in Rust, or just delete?'
date: '2026-12-12T15:00:00Z'
summary: 'I audited the memory on my AI-agent dev machine, and the biggest win was deleting one config entry, not rewriting anything in Rust.'
description: 'I audited the memory on my AI-agent dev machine, and the biggest win was deleting one config entry, not rewriting anything in Rust.'
tags: ['macos', 'performance', 'tooling', 'ai']
---

My Mac felt heavy. I run a lot of AI coding-agent sessions at once, and I had a theory: some of the background tooling was bloated, and I should rewrite it in Rust. I have done that before. I rewrote my camera app, Vigia, in Rust and it dropped to about a tenth of its previous memory (around 70 MB today).

So I did what I should always do first. I measured.

## Measure first, group by tool

Activity Monitor is a bad tool for this. It lists processes, and what I care about is tools. One tool can be five processes.

`ps` gives you resident set size per process. I group it by the command name:

```sh
ps -axo rss=,args= \
  | awk '{ n=split($2, p, "/"); k=p[n]; m[k]+=$1; c[k]++ }
         END { for (k in m) printf "%7.0f MB  %3d procs  %s\n", m[k]/1024, c[k], k }' \
  | sort -rn | head -20
```

That groups by the basename of the executable. For `node` processes you will want to group by the script instead, so look at `$3` too, or just grep for the tool you suspect.

One caveat. RSS double-counts shared pages, so every number here is an upper bound. It is still good enough to find what is big and what is silly.

## What I found

- 9 Claude Code CLI sessions: 2.2 GB total, about 250 MB each.
- 5 opencode processes: 754 MB. One `serve --service` at 259 MB plus 4 TUIs.
- computer-use MCP server: 407 MB across 10 processes.
- mcp-remote for an Asana connection: 59 MB.
- A work relay daemon compiled with Bun: 119 MB across 3 processes.
- A local LLM benchmark: 4.7 GB.

I went through them one by one and asked the same question each time: rewrite, fix, or delete.

## The ones I can't or shouldn't touch

The 4.7 GB benchmark is model weights. That is real work, not overhead. Nothing to do.

The Claude Code sessions are not mine to rewrite. 250 MB each is the cost of having a session open. The fix is boring: close the idle ones.

## The one that was pure waste

The computer-use MCP server was the interesting one. 407 MB across 10 processes.

Each agent session launched it through `npx -y computer-use-mcp`. That means every session ran two processes: an `npm exec` wrapper at roughly 40 to 48 MB, and the actual node server at about 50 MB. The wrapper does nothing useful once the server is up. It just sits there holding memory.

It was also configured globally in one agent profile's config. So every session using that profile spawned its own copy, no matter which terminal app I ran it from. Five sessions, five copies, ten processes.

And I already had a Rust MCP server, `cua`, that provides the same computer-use tools at 8 to 31 MB per instance.

The fix was not a rewrite. I deleted the config entry and killed the processes. 407 MB came back, with zero code written.

That is the pattern I want to remember. I was ready to write Rust, and the answer was `delete`.

## Check who owns the process

Before killing anything, I check the parent. If you kill a child whose parent respawns it, you have learned nothing.

```sh
# who is the parent of this pid?
ps -o ppid=,args= -p <pid>

# and what is that parent?
ps -o pid=,args= -p $(ps -o ppid= -p <pid>)
```

This is how I confirmed the `npm exec` wrappers were parents of the node servers, and that the agent sessions were parents of the wrappers. Once I knew the chain, I knew the config entry was the root.

## mcp-remote: probably also delete

An editor launches `mcp-remote` for my Asana MCP connection, through `npx -y mcp-remote@latest <url> <port> --static-oauth-client-info ...`. It costs 59 MB: 52.6 MB for node plus 6.6 MB for the npm exec wrapper.

It is a stdio-to-HTTP proxy that handles an OAuth flow. That exists because some clients only speak stdio. If the editor can talk to the remote URL directly, the proxy has no job, and the plan is to point the editor at the URL and delete the proxy.

If that does not work, then a Rust bridge becomes worth considering. The official Rust MCP SDK, `rmcp`, has client, stdio, streamable-HTTP and auth features, so the bridge would be small. But it is the fallback, not the plan.

## The relay daemon: where Rust might actually pay off

This is the only one where I think a rewrite might be justified, and even here I am going to go in order of cost.

The relay daemon is compiled with Bun and uses 119 MB across 3 processes. Two of those are idle Bun runtimes of 20+ MB each: a CLI parent that stays resident, and a roughly 100-line supervisor that only restarts the child. They do almost nothing, and each pays the full runtime baseline.

The order I will try:

1. Have the CLI `exec` the daemon instead of spawning it and waiting. The parent disappears.
2. Use Bun's `--smol` flag, available through `--compile-exec-argv`, and tighten the cache bounds.
3. Rewrite the 100-line supervisor in Rust. It is tiny, and a Rust process that only restarts a child should cost a few MB.
4. Port the full 51k-line daemon only if the numbers after steps 1 to 3 still justify it.

I would not start with step 4. A 51k-line port is months of risk to save memory I may be able to get back with a flag.

## What I took from this

Group by tool, not by process. A list sorted by process hides the fact that one config line made ten of them.

`npx` and `npm exec` double your process count. Every tool launched that way is a wrapper plus a server. For anything long-lived, install it and run the binary directly.

Per-session servers multiply by session count. If an MCP server lives in a global profile, you pay for it N times. Ask whether it needs to be global at all.

The cheapest fix is often deleting config. Of everything above, the biggest single win cost me no code.

Rewrite only long-running daemons where the runtime baseline dominates. Vigia was a good case: it stays open all day, so every megabyte it holds is held permanently. A 100-line supervisor is the same story at a smaller scale. A tool that runs for ten seconds is not worth the effort.

Measure again after each change, with the same command. That is how I know the 407 MB is real and not a guess.
