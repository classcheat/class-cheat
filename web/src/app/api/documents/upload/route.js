import { upload } from "@/app/api/utils/upload";
import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file) {
      return Response.json({ error: "No file provided" }, { status: 400 });
    }

    // Upload file and get URL
    const { url, mimeType, error } = await upload({
      buffer: Buffer.from(await file.arrayBuffer()),
      filename: file.name,
      contentType: file.type,
    });

    if (error) {
      return Response.json({ error }, { status: 500 });
    }

    // Store document info in database with user_id
    const title = file.name.replace(/\.[^/.]+$/, ""); // Remove file extension
    const fileType = file.name.split(".").pop().toUpperCase();
    const fileSize = file.size;

    const result = await sql`
      INSERT INTO documents (title, filename, file_type, file_size, file_url, subject, user_id)
      VALUES (${title}, ${file.name}, ${fileType}, ${fileSize}, ${url}, 'Uncategorized', ${session.user.id})
      RETURNING id, title, filename, file_type, file_size, file_url, subject, upload_date
    `;

    if (result.length === 0) {
      return Response.json(
        { error: "Failed to save document" },
        { status: 500 },
      );
    }

    return Response.json({
      url,
      mimeType,
      document: result[0],
    });
  } catch (error) {
    console.error("Upload error:", error);
    return Response.json({ error: "Upload failed" }, { status: 500 });
  }
}
