import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";

// Example protected page.
// With cacheComponents on (next.config.ts), anything reading cookies must sit
// inside <Suspense>; the static shell (card + heading) prerenders, the user streams in.
export default function AccountPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Account</CardTitle>
        </CardHeader>
        <Suspense fallback={<CardContent className="text-sm">Loading…</CardContent>}>
          <AccountDetails />
        </Suspense>
      </Card>
    </main>
  );
}

async function AccountDetails() {
  const supabase = await createClient();
  // Use getUser() (not getSession()) on the server: it verifies the token
  // with Supabase instead of trusting the cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <>
      <CardContent className="text-sm">Signed in as {user.email}</CardContent>
      <CardFooter className="mt-4">
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="outline">
            Sign out
          </Button>
        </form>
      </CardFooter>
    </>
  );
}
