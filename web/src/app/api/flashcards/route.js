import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

// Get all flashcard sets with optional filtering - restricted to current user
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

    let query = `
      SELECT 
        fs.*,
        fp.cards_mastered,
        fp.total_cards,
        fp.progress_percentage,
        fp.last_studied,
        COUNT(f.id) as card_count
      FROM flashcard_sets fs
      LEFT JOIN flashcard_progress fp ON fs.id = fp.set_id
      LEFT JOIN flashcards f ON fs.id = f.set_id
      WHERE fs.user_id = $1
    `;
    const params = [session.user.id];
    let paramIndex = 2;

    if (search) {
      query += ` AND (LOWER(fs.title) LIKE LOWER($${paramIndex}) OR LOWER(fs.subject) LIKE LOWER($${paramIndex}))`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    if (subject && subject !== "all") {
      query += ` AND fs.subject = $${paramIndex}`;
      params.push(subject);
      paramIndex++;
    }

    query += ` GROUP BY fs.id, fp.cards_mastered, fp.total_cards, fp.progress_percentage, fp.last_studied`;
    query += ` ORDER BY fs.created_date DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limit, offset);

    const flashcardSets = await sql(query, params);

    // Format the data to match frontend expectations
    const formattedSets = flashcardSets.map((set) => ({
      id: set.id,
      title: set.title,
      description: set.description,
      cardCount: set.card_count || 0,
      subject: set.subject,
      createdDate: set.created_date,
      lastStudied: set.last_studied,
      progress: set.progress_percentage || 0,
      difficulty: set.difficulty,
      color: set.color,
    }));

    return Response.json({ flashcardSets: formattedSets });
  } catch (error) {
    console.error("Error fetching flashcard sets:", error);
    return Response.json(
      { error: "Failed to fetch flashcard sets" },
      { status: 500 },
    );
  }
}

// Create a new flashcard set
export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { title, description, subject, difficulty, color } =
      await request.json();

    if (!title) {
      return Response.json({ error: "Title is required" }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO flashcard_sets (title, description, subject, difficulty, color, user_id)
      VALUES (${title}, ${description || ""}, ${subject || "Uncategorized"}, ${difficulty || "Medium"}, ${color || "#38C5B0"}, ${session.user.id})
      RETURNING *
    `;

    if (result.length === 0) {
      return Response.json(
        { error: "Failed to create flashcard set" },
        { status: 500 },
      );
    }

    // Create initial progress entry
    await sql`
      INSERT INTO flashcard_progress (set_id, cards_mastered, total_cards, progress_percentage)
      VALUES (${result[0].id}, 0, 0, 0)
    `;

    return Response.json({ flashcardSet: result[0] });
  } catch (error) {
    console.error("Error creating flashcard set:", error);
    return Response.json(
      { error: "Failed to create flashcard set" },
      { status: 500 },
    );
  }
}
