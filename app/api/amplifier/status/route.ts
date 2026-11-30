import { connection } from "next/server";
import { handleStatus } from "@/lib/amplifier/routes";

export async function GET(request: Request) {
  await connection();
  return handleStatus(request);
}
