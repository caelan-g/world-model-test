import { Suspense } from "react";
import Link from "next/link";
import { login, signup } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type SearchParams = Promise<{ message?: string }>;

// Shared by /login and /signup: same fields, different action and wording.
export default function AuthForm({
  mode,
  searchParams,
}: {
  mode: "login" | "signup";
  searchParams: SearchParams;
}) {
  const isLogin = mode === "login";
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{isLogin ? "Log in" : "Create an account"}</CardTitle>
          <CardDescription>
            {isLogin
              ? "Welcome back. Enter your email and password."
              : "Sign up with an email and password."}
          </CardDescription>
        </CardHeader>
        <form action={isLogin ? login : signup}>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={isLogin ? "current-password" : "new-password"}
                required
                minLength={6}
              />
            </div>
            <Suspense>
              <Message searchParams={searchParams} />
            </Suspense>
          </CardContent>
          <CardFooter className="mt-6 flex flex-col gap-3">
            <Button type="submit" className="w-full">
              {isLogin ? "Log in" : "Sign up"}
            </Button>
            <p className="text-sm text-muted-foreground">
              {isLogin ? "No account? " : "Already have an account? "}
              <Link href={isLogin ? "/signup" : "/login"} className="underline underline-offset-4">
                {isLogin ? "Sign up" : "Log in"}
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}

// searchParams is request-time data, so it streams in behind <Suspense>.
async function Message({ searchParams }: { searchParams: SearchParams }) {
  const { message } = await searchParams;
  return message ? <p className="text-sm text-muted-foreground">{message}</p> : null;
}
