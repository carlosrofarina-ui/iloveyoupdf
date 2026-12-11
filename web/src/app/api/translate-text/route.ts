import { handleTranslateText } from "@/lib/translate/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleTranslateText(req);
