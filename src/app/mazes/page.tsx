import MazeList from "@/components/MazeList";

// The list is client-side: logged-out saves live in this browser's
// localStorage, which only the browser can read.
export default function MazesPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8">
      <MazeList />
    </main>
  );
}
