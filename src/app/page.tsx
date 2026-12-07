import MazeEditor from "@/components/MazeEditor";

// Server component: just layout. All state/clicks live in MazeEditor
// ("use client"). The top nav comes from the root layout.
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-center px-4 py-8">
      <MazeEditor />
    </main>
  );
}
