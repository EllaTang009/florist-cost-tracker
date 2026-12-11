export default function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="z-30 bg-zinc-50 dark:bg-black md:sticky md:top-14 md:-mt-8 md:mb-4 md:flex md:h-[4.5rem] md:flex-col md:justify-center">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{title}</h1>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>
    </div>
  );
}
