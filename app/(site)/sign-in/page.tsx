import type { Metadata } from "next";
import { AuthScreen } from "@/components/site/auth-screen";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default function SignInPage() {
  return <AuthScreen mode="sign-in" />;
}
