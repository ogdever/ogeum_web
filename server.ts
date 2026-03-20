import express from "express";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: ".env.local" });
dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: "10mb" }));

let supabaseClient: ReturnType<typeof createClient> | null = null;

const getStorageBucket = () => process.env.SUPABASE_STORAGE_BUCKET || "attachments";

const getSupabase = () => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  }

  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  return supabaseClient;
};

const asyncHandler = (
  handler: express.RequestHandler,
): express.RequestHandler => {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
};

const initialDepts = [
  { code: "001", name: "교장" },
  { code: "002", name: "교감" },
  { code: "003", name: "교무기획부" },
  { code: "004", name: "교수학습지원부" },
  { code: "005", name: "교육연구부" },
  { code: "006", name: "생활안전교육부" },
  { code: "007", name: "상담복지부" },
  { code: "008", name: "과학정보교육부" },
  { code: "009", name: "체육보건교육부" },
  { code: "010", name: "진로진학부" },
  { code: "011", name: "1학년부" },
  { code: "012", name: "2학년부" },
  { code: "013", name: "3학년부" },
  { code: "014", name: "행정실" },
  { code: "015", name: "공지사항" },
];

const parseDataUrl = (value: string) => {
  const match = value.match(/^data:(.+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
};

const sanitizeFileName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_");

const getPublicUrl = (filePath: string) => {
  const { data } = getSupabase().storage.from(getStorageBucket()).getPublicUrl(filePath);
  return data.publicUrl;
};

const isMissingCompletedAtColumn = (message: string) =>
  message.toLowerCase().includes("completed_at") && message.toLowerCase().includes("column");

const cleanupExpiredCompletedRepairs = async (supabase: ReturnType<typeof createClient>) => {
  const nowIso = new Date().toISOString();
  const cutoffIso = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

  // Start retention timer from first completed toggle for legacy rows.
  const { error: stampError } = await supabase
    .from("repairs")
    .update({ completed_at: nowIso } as never)
    .eq("is_completed", true)
    .is("completed_at", null);

  if (stampError && !isMissingCompletedAtColumn(stampError.message)) {
    throw stampError;
  }

  const { error: deleteError } = await supabase
    .from("repairs")
    .delete()
    .eq("is_completed", true)
    .lte("completed_at", cutoffIso);

  if (deleteError && !isMissingCompletedAtColumn(deleteError.message)) {
    throw deleteError;
  }
};

const ensureDefaultDepartments = async () => {
  const supabase = getSupabase();
  const { count, error } = await supabase
    .from("departments")
    .select("code", { count: "exact", head: true });

  if (error) {
    throw error;
  }

  if ((count || 0) === 0) {
    const { error: insertError } = await supabase.from("departments").insert(initialDepts);
    if (insertError) {
      throw insertError;
    }
  }
};

// API Routes
app.get("/api/departments", asyncHandler(async (_req, res) => {
  const supabase = getSupabase();
  try {
    await ensureDefaultDepartments();
    const { data, error } = await supabase
      .from("departments")
      .select("code, name")
      .order("code", { ascending: true });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json(data || []);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
}));

app.get("/api/repairs", asyncHandler(async (_req, res) => {
  const supabase = getSupabase();
  await cleanupExpiredCompletedRepairs(supabase);
  const { data, error } = await supabase
    .from("repairs")
    .select("id, date, content, location, applicant, is_completed, created_at")
    .order("date", { ascending: false })
    .order("id", { ascending: false });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const normalized = (data || []).map((row) => ({
    ...row,
    is_completed: !!row.is_completed,
  }));

  res.json(normalized);
}));

app.post("/api/repairs", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { id, date, content, location, applicant } = req.body;

  if (!date || !content || !location || !applicant) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  if (id) {
    const { error } = await supabase
      .from("repairs")
      .update({ date, content, location, applicant })
      .eq("id", id);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json({ success: true });
  }

  const { error } = await supabase.from("repairs").insert({
    date,
    content,
    location,
    applicant,
    is_completed: false,
  });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ success: true });
}));

app.patch("/api/repairs/:id/toggle", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { id } = req.params;
  const { is_completed } = req.body;

  const updatePayload = {
    is_completed: !!is_completed,
    completed_at: is_completed ? new Date().toISOString() : null,
  };

  const { error } = await supabase
    .from("repairs")
    .update(updatePayload as never)
    .eq("id", id);

  if (error && isMissingCompletedAtColumn(error.message)) {
    const { error: fallbackError } = await supabase
      .from("repairs")
      .update({ is_completed: !!is_completed })
      .eq("id", id);

    if (fallbackError) {
      return res.status(500).json({ error: fallbackError.message });
    }
  } else if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ success: true });
}));

app.delete("/api/repairs/:id", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { id } = req.params;
  const { error } = await supabase.from("repairs").delete().eq("id", id);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ success: true });
}));

app.post("/api/departments", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { departments } = req.body;
  if (!Array.isArray(departments)) {
    return res.status(400).json({ error: "Invalid data" });
  }

  const sanitized = departments
    .map((dept: { code: string; name: string }) => ({
      code: String(dept.code || "").trim(),
      name: String(dept.name || "").trim(),
    }))
    .filter((dept: { code: string; name: string }) => dept.code && dept.name);

  const { error: deleteError } = await supabase.from("departments").delete().neq("code", "");
  if (deleteError) {
    return res.status(500).json({ error: deleteError.message });
  }

  if (sanitized.length > 0) {
    const { error: insertError } = await supabase.from("departments").insert(sanitized);
    if (insertError) {
      return res.status(500).json({ error: insertError.message });
    }
  }

  res.json({ success: true });
}));

app.get("/api/schedules/:date", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { date } = req.params;
  const { data, error } = await supabase
    .from("schedules")
    .select("id, date, dept_code, dept_name, content, file_name, file_path, file_data, updated_at")
    .eq("date", date)
    .order("dept_code", { ascending: true });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const mapped = (data || []).map((row) => ({
    ...row,
    file_data: row.file_path ? getPublicUrl(row.file_path) : row.file_data,
  }));

  res.json(mapped);
}));

app.post("/api/schedules", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { date, dept_code, dept_name, content, file_name, file_data } = req.body;

  if (!date || !dept_code || !dept_name) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const { data: existingRow, error: existingError } = await supabase
    .from("schedules")
    .select("file_name, file_path, file_data")
    .eq("date", date)
    .eq("dept_code", dept_code)
    .maybeSingle();

  if (existingError) {
    return res.status(500).json({ error: existingError.message });
  }

  let nextFileName: string | null = existingRow?.file_name || null;
  let nextFilePath: string | null = existingRow?.file_path || null;
  let nextFileData: string | null = existingRow?.file_data || null;

  if (typeof file_data === "string" && file_data.startsWith("data:")) {
    if (!file_name) {
      return res.status(400).json({ error: "file_name is required when uploading file data" });
    }

    const parsed = parseDataUrl(file_data);
    if (!parsed) {
      return res.status(400).json({ error: "Invalid file_data format" });
    }

    const safeFileName = sanitizeFileName(file_name);
    const ext = safeFileName.includes(".") ? safeFileName.split(".").pop() : "bin";
    const filePath = `schedules/${date}/${dept_code}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const fileBuffer = Buffer.from(parsed.base64, "base64");

    const { error: uploadError } = await supabase.storage
      .from(getStorageBucket())
      .upload(filePath, fileBuffer, {
        contentType: parsed.mimeType,
        upsert: true,
      });

    if (uploadError) {
      return res.status(500).json({ error: uploadError.message });
    }

    nextFilePath = filePath;
    nextFileData = getPublicUrl(filePath);
    nextFileName = file_name;
  } else if (!file_name || !file_data) {
    nextFileName = null;
    nextFileData = null;
    nextFilePath = null;
  }

  const payload = {
    date,
    dept_code,
    dept_name,
    content: content || "",
    file_name: nextFileName,
    file_path: nextFilePath,
    file_data: nextFileData,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("schedules")
    .upsert(payload, { onConflict: "date,dept_code" });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ success: true });
}));

app.delete("/api/schedules", asyncHandler(async (req, res) => {
  const supabase = getSupabase();
  const { date, dept_code } = req.body;

  if (!date || !dept_code) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const { data: existingRow, error: existingError } = await supabase
    .from("schedules")
    .select("file_path")
    .eq("date", date)
    .eq("dept_code", dept_code)
    .maybeSingle();

  if (existingError) {
    return res.status(500).json({ error: existingError.message });
  }

  if (!existingRow) {
    return res.status(404).json({ error: "Schedule not found" });
  }

  if (existingRow.file_path) {
    const { error: storageError } = await supabase.storage
      .from(getStorageBucket())
      .remove([existingRow.file_path]);

    if (storageError) {
      return res.status(500).json({ error: storageError.message });
    }
  }

  const { error: deleteError } = await supabase
    .from("schedules")
    .delete()
    .eq("date", date)
    .eq("dept_code", dept_code);

  if (deleteError) {
    return res.status(500).json({ error: deleteError.message });
  }

  res.json({ success: true });
}));

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : "Unknown error";
  console.error(message);
  res.status(500).json({ error: message });
});

async function startServer() {

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(process.cwd(), "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(process.cwd(), "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
