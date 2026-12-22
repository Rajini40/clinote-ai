import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

const PDF_BUCKET = "generated-pdfs";
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Pragma": "no-cache",
  "X-Content-Type-Options": "nosniff",
};

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createAuthenticatedFetch(supabaseKey: string, accessToken: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(input, { ...init, headers });
  };
}

function privateError(status: number, message: string): Response {
  return new Response(message, { status, headers: PRIVATE_HEADERS });
}

export const Route = createFileRoute("/api/consultations/$consultationId/pdf")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const consultationId = z.string().uuid().safeParse(params.consultationId);
        if (!consultationId.success) return privateError(400, "Invalid consultation.");

        const authorization = request.headers.get("authorization") ?? "";
        if (!authorization.startsWith("Bearer ")) return privateError(401, "Authentication required.");
        const accessToken = authorization.slice("Bearer ".length).trim();
        if (!accessToken || accessToken.split(".").length !== 3) {
          return privateError(401, "Authentication required.");
        }

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!supabaseUrl || !supabaseKey) return privateError(500, "File service unavailable.");

        const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
          global: {
            fetch: createAuthenticatedFetch(supabaseKey, accessToken),
          },
          auth: {
            storage: undefined,
            persistSession: false,
            autoRefreshToken: false,
          },
        });

        try {
          // Revalidate the bearer against Auth for every request; subsequent table and
          // Storage reads use this same user's token so current RLS rules are applied.
          const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
          if (authError || !authData.user) return privateError(401, "Authentication required.");

          const { data: consultation, error: consultationError } = await supabase
            .from("consultations")
            .select("pdf_path")
            .eq("id", consultationId.data)
            .maybeSingle();
          if (consultationError) return privateError(500, "Unable to authorize this download.");
          if (!consultation?.pdf_path) return privateError(404, "PDF not found.");

          // This RLS-protected read independently checks current Storage permissions.
          const { data: pdf, error: storageError } = await supabase.storage
            .from(PDF_BUCKET)
            .download(consultation.pdf_path);
          if (storageError || !pdf) return privateError(404, "PDF not found.");

          // Reject unexpected objects before returning them with a PDF content type.
          // Generated reports from pdf-lib start with the %PDF- signature.
          if (await pdf.slice(0, 5).text() !== "%PDF-") {
            return privateError(502, "Stored report is not a valid PDF.");
          }

          const disposition = new URL(request.url).searchParams.get("disposition") === "inline"
            ? "inline"
            : "attachment";
          return new Response(pdf, {
            status: 200,
            headers: {
              ...PRIVATE_HEADERS,
              "Content-Type": "application/pdf",
              "Content-Disposition": `${disposition}; filename="MediScribe-${consultationId.data}.pdf"`,
              "Content-Length": String(pdf.size),
            },
          });
        } catch {
          return privateError(502, "Unable to retrieve the PDF right now.");
        }
      },
    },
  },
});