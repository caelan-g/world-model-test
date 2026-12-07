import { Suspense } from "react";
import SavedMazeLoader from "@/components/SavedMazeLoader";

// params is request-time data, so it's read behind <Suspense> (cacheComponents).
export default function SavedMazePage({ params }: PageProps<"/mazes/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center px-4 py-8">
      <Suspense fallback={<p className="text-muted-foreground">Loading maze…</p>}>
        <Loader params={params} />
      </Suspense>
    </main>
  );
}

async function Loader({ params }: { params: PageProps<"/mazes/[id]">["params"] }) {
  const { id } = await params;
  return <SavedMazeLoader id={id} />;
}
