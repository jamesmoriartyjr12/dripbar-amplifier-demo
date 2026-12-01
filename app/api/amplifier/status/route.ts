import { connection } from "next/server";
import { handleStatus } from "@/lib/amplifier/routes";

export async function GET() {
  await connection();
  return handleStatus();
}
