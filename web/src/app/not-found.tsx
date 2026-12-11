// Requests outside any locale (rare: middleware adds one) fall back to a plain redirect.
import { redirect } from "next/navigation";
export default function RootNotFound() { redirect("/pt-BR/404"); }
