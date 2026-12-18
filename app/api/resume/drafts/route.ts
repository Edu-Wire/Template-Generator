/**
 * app/api/resume/drafts/route.ts
 *
 * Server-side MongoDB draft persistence API for Resume Builder.
 * Synchronizes with client localStorage for multi-device recovery.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { accessibleRecordsFilter, canAccessRecord, requireSession } from "@/lib/auth/session";
import { ResumeDraftModel } from "@/models/ResumeDraft";
import type { ResumeDraftRecord } from "@/features/document-generator/types/draft";

export async function GET(req: NextRequest) {
  try {
    const studentId = req.nextUrl.searchParams.get("studentId")?.trim() || null;
    const programId = req.nextUrl.searchParams.get("programId")?.trim() || null;
    const auth = await requireSession(req, { studentId });
    if (auth.response) return auth.response;
    await connectToDatabase();
    // Optional scoping by stable ids (never by name); access filter always applies.
    const scope: Record<string, unknown> = { ...accessibleRecordsFilter(auth.session) };
    const clauses: Record<string, unknown>[] = [scope];
    if (studentId) clauses.push({ studentId });
    if (programId) clauses.push({ programId });
    const drafts = await ResumeDraftModel.find(clauses.length > 1 ? { $and: clauses } : scope)
      .sort({ savedAt: -1 })
      .limit(50);
    return NextResponse.json({ success: true, drafts });
  } catch (err: unknown) {
    console.error("[api] request failed:", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ResumeDraftRecord;
    const auth = await requireSession(req, { studentId: body?.studentId ?? null });
    if (auth.response) return auth.response;
    await connectToDatabase();

    if (!body || typeof body !== "object" || !body.data) {
      return NextResponse.json({ success: false, error: "Invalid draft payload." }, { status: 400 });
    }
    const id = body.id || `resume-${crypto.randomUUID()}`;

    // Overwriting an existing draft requires access to it.
    const existing = await ResumeDraftModel.findOne({ id }).select("studentId createdBy").lean();
    if (existing && !canAccessRecord(auth.session, existing)) {
      return NextResponse.json({ success: false, error: "Draft not found." }, { status: 404 });
    }

    const { createdBy: _ignoredOwner, ...fields } = body;
    void _ignoredOwner;
    const saved = await ResumeDraftModel.findOneAndUpdate(
      { id },
      {
        $setOnInsert: { createdBy: auth.session.sub },
        $set: {
          ...fields,
          id,
          savedAt: body.savedAt || new Date().toISOString(),
        },
      },
      { upsert: true, new: true }
    );

    return NextResponse.json({ success: true, draft: saved });
  } catch (err: unknown) {
    console.error("[api] request failed:", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
