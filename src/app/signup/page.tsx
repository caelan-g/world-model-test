import AuthForm from "@/components/AuthForm";

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return <AuthForm mode="signup" searchParams={searchParams} />;
}
