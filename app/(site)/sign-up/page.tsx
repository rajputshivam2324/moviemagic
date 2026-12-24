import type { Metadata } from "next";
import { AuthScreen } from "@/components/site/auth-screen";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default function SignUpPage() {
  return <AuthScreen mode="sign-up" />;
}
