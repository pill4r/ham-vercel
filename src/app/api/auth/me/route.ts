import { NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/server/auth";

export async function GET() {
  const user = await getExistingSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}
