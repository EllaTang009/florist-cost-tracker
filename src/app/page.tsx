export default function Home() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-zinc-50 dark:bg-black">
      <main className="flex w-full max-w-2xl flex-col items-center gap-6 rounded-2xl border border-zinc-200 bg-white px-10 py-16 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <span aria-hidden className="text-5xl">
          &#x1F339;
        </span>
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Florist Cost Tracker
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Phase 0 scaffold — app, database and Docker are wired up.
        </p>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Phase 0 脚手架 — 应用、数据库与 Docker 已就绪。
        </p>
        <a
          href="/api/health"
          className="rounded-full bg-zinc-900 px-5 py-2.5 font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          Check API health
        </a>
      </main>
    </div>
  );
}
