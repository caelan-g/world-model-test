import AuthForm from "@/components/AuthForm";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return <AuthForm mode="login" searchParams={searchParams} />;
}
