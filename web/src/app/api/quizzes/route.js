import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

// Get all quizzes with optional filtering - restricted to current user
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
        q.*,
        d.title as source_document_title,
        COUNT(qa.id) as attempt_count,
        MAX(qa.score_percentage) as best_score,
        MAX(qa.attempt_date) as last_taken
      FROM quizzes q
      LEFT JOIN documents d ON q.source_document_id = d.id
      LEFT JOIN quiz_attempts qa ON q.id = qa.quiz_id
      WHERE q.user_id = $1
    `;
    const params = [session.user.id];
    let paramIndex = 2;

    if (search) {
      query += ` AND (LOWER(q.title) LIKE LOWER($${paramIndex}) OR LOWER(q.subject) LIKE LOWER($${paramIndex}))`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    if (subject && subject !== "all") {
      query += ` AND q.subject = $${paramIndex}`;
      params.push(subject);
      paramIndex++;
    }

    query += ` GROUP BY q.id, d.title`;
    query += ` ORDER BY q.created_date DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limit, offset);

    const quizzes = await sql(query, params);

    // Format the data to match frontend expectations
    const formattedQuizzes = quizzes.map((quiz) => ({
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      questionCount: quiz.question_count,
      subject: quiz.subject,
      difficulty: quiz.difficulty,
      estimatedTime: `${quiz.estimated_time_minutes} mins`,
      sourceDocument: quiz.source_document_title || "Unknown Document",
      createdDate: quiz.created_date,
      lastTaken: quiz.last_taken,
      bestScore: quiz.best_score,
      attempts: quiz.attempt_count || 0,
      color: quiz.color,
    }));

    return Response.json({ quizzes: formattedQuizzes });
  } catch (error) {
    console.error("Error fetching quizzes:", error);
    return Response.json({ error: "Failed to fetch quizzes" }, { status: 500 });
  }
}

// Create a new quiz
export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const {
      title,
      description,
      subject,
      difficulty,
      source_document_id,
      question_count,
      estimated_time_minutes,
      color,
    } = await request.json();

    if (!title) {
      return Response.json({ error: "Title is required" }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO quizzes (title, description, subject, difficulty, source_document_id, question_count, estimated_time_minutes, color, user_id)
      VALUES (
        ${title}, 
        ${description || ""}, 
        ${subject || "Uncategorized"}, 
        ${difficulty || "Medium"}, 
        ${source_document_id || null}, 
        ${question_count || 10}, 
        ${estimated_time_minutes || 15}, 
        ${color || "#794CFF"},
        ${session.user.id}
      )
      RETURNING *
    `;

    if (result.length === 0) {
      return Response.json({ error: "Failed to create quiz" }, { status: 500 });
    }

    return Response.json({ quiz: result[0] });
  } catch (error) {
    console.error("Error creating quiz:", error);
    return Response.json({ error: "Failed to create quiz" }, { status: 500 });
  }
}
