import Link from "next/link";
import type { ReactNode } from "react";
export function AuthShell({ children, title, subtitle }: { children: ReactNode; title: string; subtitle: string }) {
  return <main className="auth-page"><Link href="/" className="brand"><span className="brand-mark">V</span> virallens <span className="brand-suffix">/ documents</span></Link><section className="auth-card"><div className="eyebrow">PRIVATE BY DESIGN</div><h1>{title}</h1><p className="muted">{subtitle}</p>{children}</section><p className="auth-foot">Your documents stay yours. Always.</p></main>;
}
