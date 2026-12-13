import Link from '@/components/Link'
import Image from '@/components/Image'
import Tag from '@/components/Tag'
import { PageSEO } from '@/components/SEO'
import SocialIcon from '@/components/social-icons'
import siteMetadata from '@/data/siteMetadata'
import resume from '@/data/resume'
import projectsData from '@/data/projectsData'
import { getAllFilesFrontMatter } from '@/lib/mdx'
import formatDate from '@/lib/utils/formatDate'

const MAX_POSTS = 5
const MAX_ROLES = 5

export async function getStaticProps() {
  const posts = await getAllFilesFrontMatter('blog')
  return { props: { posts: posts.slice(0, MAX_POSTS) } }
}

const SectionHeader = ({ title, href, cta }) => (
  <div className="mb-6 flex items-baseline justify-between">
    <h2 className="text-sm font-semibold uppercase tracking-widest text-gray-500 dark:text-gray-400">
      {title}
    </h2>
    {href && (
      <Link
        href={href}
        className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400"
      >
        {cta} &rarr;
      </Link>
    )}
  </div>
)

export default function Home({ posts }) {
  const [current, ...previous] = resume.experience

  return (
    <>
      <PageSEO title={siteMetadata.title} description={siteMetadata.description} />

      <section className="flex flex-col-reverse gap-10 pb-16 pt-6 sm:flex-row sm:items-center sm:pt-12">
        <div className="flex-1">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-gray-200 px-3 py-1 text-sm text-gray-600 dark:border-gray-800 dark:text-gray-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {resume.title} · {resume.location}
          </p>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-gray-900 dark:text-gray-100 md:text-6xl">
            I build systems that
            <span className="block text-primary-600 dark:text-primary-400">
              run the real world.
            </span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-gray-600 dark:text-gray-400">
            I&apos;m Matheus, a software engineer with 15+ years across backend and frontend.
            Today I lead the Labor Management System at Stord: warehouse activity, employee time,
            productivity and billing, in Elixir and React. On the side I write native tools in
            Rust.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/resume"
              className="rounded-lg bg-primary-600 px-5 py-2.5 font-medium text-white shadow-sm hover:bg-primary-700"
            >
              View resume
            </Link>
            <Link
              href="/blog"
              className="rounded-lg border border-gray-300 px-5 py-2.5 font-medium text-gray-900 hover:border-primary-500 dark:border-gray-700 dark:text-gray-100"
            >
              Read the blog
            </Link>
            <div className="ml-1 flex gap-3">
              <SocialIcon kind="github" href={siteMetadata.github} size="6" />
              <SocialIcon kind="linkedin" href={siteMetadata.linkedin} size="6" />
              <SocialIcon kind="twitter" href={siteMetadata.twitter} size="6" />
            </div>
          </div>
        </div>
        <Image
          src="/static/images/avatar.jpg"
          alt={resume.name}
          width={176}
          height={176}
          className="rounded-2xl ring-1 ring-gray-200 dark:ring-gray-800"
        />
      </section>

      <section className="border-t border-gray-200 py-12 dark:border-gray-800">
        <SectionHeader title="Experience" href="/resume" cta="Full resume" />
        <div className="rounded-2xl border border-gray-200 p-6 dark:border-gray-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {current.role}
            </h3>
            <span className="text-sm text-gray-500 dark:text-gray-400">{current.period}</span>
          </div>
          <p className="text-primary-600 dark:text-primary-400">{current.company}</p>
          <p className="mt-3 text-gray-600 dark:text-gray-400">{current.intro}</p>
        </div>
        <ul className="mt-4 divide-y divide-gray-200 dark:divide-gray-800">
          {previous.slice(0, MAX_ROLES - 1).map(({ role, company, period }) => (
            <li
              key={`${company}-${period}`}
              className="flex flex-wrap items-baseline justify-between gap-2 px-1 py-4"
            >
              <span>
                <span className="font-medium text-gray-900 dark:text-gray-100">{company}</span>
                <span className="text-gray-500 dark:text-gray-400"> · {role}</span>
              </span>
              <span className="text-sm text-gray-500 dark:text-gray-400">{period}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-gray-200 py-12 dark:border-gray-800">
        <SectionHeader title="Projects" />
        <div className="grid gap-4 sm:grid-cols-2">
          {projectsData.map(({ title, description, imgSrc, href, stack }) => (
            <Link
              key={title}
              href={href}
              className="group flex gap-4 rounded-2xl border border-gray-200 p-5 transition hover:border-primary-500 dark:border-gray-800 dark:hover:border-primary-400"
            >
              <Image src={imgSrc} alt="" width={56} height={56} className="h-14 w-14 shrink-0" />
              <div>
                <h3 className="font-semibold text-gray-900 group-hover:text-primary-600 dark:text-gray-100 dark:group-hover:text-primary-400">
                  {title} <span aria-hidden="true">&#8599;</span>
                </h3>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{description}</p>
                <p className="mt-3 text-xs font-medium text-gray-500 dark:text-gray-400">
                  {stack.join(' · ')}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="border-t border-gray-200 py-12 dark:border-gray-800">
        <SectionHeader title="Latest writing" href="/blog" cta="All posts" />
        <ul className="divide-y divide-gray-200 dark:divide-gray-800">
          {!posts.length && 'No posts found.'}
          {posts.map(({ slug, date, title, summary, tags }) => (
            <li key={slug} className="py-6">
              <time dateTime={date} className="text-sm text-gray-500 dark:text-gray-400">
                {formatDate(date)}
              </time>
              <h3 className="mt-1 text-xl font-semibold">
                <Link
                  href={`/blog/${slug}`}
                  className="text-gray-900 hover:text-primary-600 dark:text-gray-100 dark:hover:text-primary-400"
                >
                  {title}
                </Link>
              </h3>
              {tags.length > 0 && (
                <div className="mt-1 flex flex-wrap">
                  {tags.map((tag) => (
                    <Tag key={tag} text={tag} />
                  ))}
                </div>
              )}
              {summary && <p className="mt-2 text-gray-600 dark:text-gray-400">{summary}</p>}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
