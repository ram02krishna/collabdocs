export default function Loading() {
  return (
    <div
      className="mx-auto w-full max-w-7xl animate-pulse px-4 py-6 sm:px-8 sm:py-10"
      aria-busy="true"
      aria-label="Loading page"
    >
      <div className="h-48 rounded-3xl bg-subtle" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-40 rounded-2xl bg-subtle" />
        ))}
      </div>
    </div>
  );
}
