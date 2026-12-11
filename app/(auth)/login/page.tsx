import { AuthForm } from "@/components/auth/AuthForm";
import { AuthShell } from "@/components/auth/AuthShell";
export default function LoginPage() { return <AuthShell title="Welcome back." subtitle="Sign in to return to your document library."><AuthForm mode="login" /></AuthShell>; }
