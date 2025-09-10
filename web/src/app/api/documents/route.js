import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

// Get all documents with optional filtering - restricted to current user
export async function GET(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search");
    const subject = searchParams.get("subject");
    const limit = parseInt(searchParams.get("limit")) || 50;
    const offset = parseInt(searchParams.get("offset")) || 0;

    let query = "SELECT * FROM documents WHERE user_id = $1";
    const params = [session.user.id];
    let paramIndex = 2;

    if (search) {
      query += ` AND (LOWER(title) LIKE LOWER($${paramIndex}) OR LOWER(subject) LIKE LOWER($${paramIndex}))`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    if (subject && subject !== "all") {
      query += ` AND subject = $${paramIndex}`;
      params.push(subject);
      paramIndex++;
    }

    query += ` ORDER BY upload_date DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limit, offset);

    const documents = await sql(query, params);

    return Response.json({ documents });
  } catch (error) {
    console.error("Error fetching documents:", error);
    return Response.json(
      { error: "Failed to fetch documents" },
      { status: 500 },
    );
  }
}

// Create a new document entry (for manual entry without file upload)
export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { title, filename, file_type, file_size, file_url, subject } =
      await request.json();

    if (!title || !filename || !file_type || !file_size || !file_url) {
      return Response.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    const result = await sql`
      INSERT INTO documents (title, filename, file_type, file_size, file_url, subject, user_id)
      VALUES (${title}, ${filename}, ${file_type}, ${file_size}, ${file_url}, ${subject || "Uncategorized"}, ${session.user.id})
      RETURNING *
    `;

    if (result.length === 0) {
      return Response.json(
        { error: "Failed to create document" },
        { status: 500 },
      );
    }

    return Response.json({ document: result[0] });
  } catch (error) {
    console.error("Error creating document:", error);
    return Response.json(
      { error: "Failed to create document" },
      { status: 500 },
    );
  }
}
