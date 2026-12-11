"use client";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle({ label }: { label: string }) {
  const toggle = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  };
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label}
      className="size-10 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night-2">
      <Moon className="size-5 dark:hidden" aria-hidden />
      <Sun className="size-5 hidden dark:block" aria-hidden />
    </button>
  );
}
