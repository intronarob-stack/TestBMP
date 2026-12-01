import Link from "next/link";
import { LogoutButton } from "./LogoutButton";

export function Header({ user, href = "/" }: { user?: string; href?: string }) {
  return (
    <header className="no-print border-b-2 border-brand bg-ink text-white">
      <div className="flex h-14 items-center justify-between px-6">
        <Link href={href} className="text-2xl font-bold tracking-tight">
          Deloitte<span className="text-brand">.</span>
        </Link>
        {user && (
          <div className="flex items-center gap-4 text-sm">
            <span className="text-neutral-300">{user}</span>
            <LogoutButton />
          </div>
        )}
      </div>
    </header>
  );
}
