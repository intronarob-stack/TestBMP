"use client";

import { useRouter } from "next/navigation";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="rounded border border-neutral-600 px-3 py-1 text-xs hover:bg-neutral-800"
      onClick={async () => {
        await fetch("/api/logout", { method: "POST" });
        router.replace("/");
        router.refresh();
      }}
    >
      Log out
    </button>
  );
}
