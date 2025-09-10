import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";
import {
  checkSubscriptionAccess,
  isAdmin,
} from "@/app/api/utils/subscriptionMiddleware";

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { user_id } = params;
    const requestingUserId = session.user.id;
    const userEmail = session.user.email;
    const adminAccess = isAdmin(userEmail);

    // Security check: Users can only access their own library unless they're admin
    if (user_id !== requestingUserId && !adminAccess) {
      return Response.json(
        {
          error: "Access denied",
          message: "You can only access your own library",
        },
        { status: 403 },
      );
    }

    // Get subscription status
    const subscriptionCheck = await checkSubscriptionAccess(
      user_id,
      "library_access",
    );

    // Log the library access
    console.log(
      `[Library Access] Requesting User: ${requestingUserId} | Target User: ${user_id} | Admin: ${adminAccess}`,
    );

    // Fetch documents with summaries
    const documents = await sql`
      SELECT 
        id,
        title,
        course,
        university,
        filename,
        file_type,
        file_size,
        file_url,
        summary,
        audio_url,
        subject,
        created_at,
        updated_at
      FROM documents 
      WHERE user_id = ${user_id}
      ORDER BY created_at DESC
    `;

    // Fetch flashcards grouped by document
    const flashcards = await sql`
      SELECT 
        f.id,
        f.document_id,
        f.question,
        f.answer,
        f.learned,
        f.created_at,
        d.title as document_title
      FROM flashcards_qa f
      LEFT JOIN documents d ON f.document_id = d.id
      WHERE f.user_id = ${user_id}
      ORDER BY f.created_at DESC
    `;

    // Fetch quizzes with their questions
    const quizzes = await sql`
      SELECT 
        q.id,
        q.document_id,
        q.title,
        q.questions,
        q.created_at,
        d.title as document_title
      FROM quizzes_enhanced q
      LEFT JOIN documents d ON q.document_id = d.id
      WHERE q.user_id = ${user_id}
      ORDER BY q.created_at DESC
    `;

    // Fetch quiz results for performance tracking
    const quizResults = await sql`
      SELECT 
        qr.id,
        qr.quiz_id,
        qr.score,
        qr.answers,
        qr.created_at,
        q.title as quiz_title
      FROM quiz_results qr
      LEFT JOIN quizzes_enhanced q ON qr.quiz_id = q.id
      WHERE qr.user_id = ${user_id}
      ORDER BY qr.created_at DESC
    `;

    // Group flashcards by document
    const flashcardsByDocument = {};
    flashcards.forEach((flashcard) => {
      const docId = flashcard.document_id || "unlinked";
      if (!flashcardsByDocument[docId]) {
        flashcardsByDocument[docId] = [];
      }
      flashcardsByDocument[docId].push(flashcard);
    });

    // Group quiz results by quiz
    const resultsByQuiz = {};
    quizResults.forEach((result) => {
      if (!resultsByQuiz[result.quiz_id]) {
        resultsByQuiz[result.quiz_id] = [];
      }
      resultsByQuiz[result.quiz_id].push(result);
    });

    // Calculate statistics
    const stats = {
      totalDocuments: documents.length,
      totalFlashcards: flashcards.length,
      totalQuizzes: quizzes.length,
      totalQuizAttempts: quizResults.length,
      documentsWithSummary: documents.filter((doc) => doc.summary).length,
      learnedFlashcards: flashcards.filter((card) => card.learned).length,
      averageQuizScore:
        quizResults.length > 0
          ? Math.round(
              quizResults.reduce((sum, result) => sum + result.score, 0) /
                quizResults.length,
            )
          : 0,
    };

    // Prepare enhanced documents with related content
    const enhancedDocuments = documents.map((doc) => ({
      ...doc,
      flashcards: flashcardsByDocument[doc.id] || [],
      flashcardCount: (flashcardsByDocument[doc.id] || []).length,
      relatedQuizzes: quizzes.filter((quiz) => quiz.document_id === doc.id),
      quizCount: quizzes.filter((quiz) => quiz.document_id === doc.id).length,
    }));

    // Prepare enhanced quizzes with results
    const enhancedQuizzes = quizzes.map((quiz) => ({
      ...quiz,
      questions: quiz.questions, // Already parsed from JSONB
      questionCount: Array.isArray(quiz.questions) ? quiz.questions.length : 0,
      results: resultsByQuiz[quiz.id] || [],
      attemptCount: (resultsByQuiz[quiz.id] || []).length,
      bestScore:
        (resultsByQuiz[quiz.id] || []).length > 0
          ? Math.max(...(resultsByQuiz[quiz.id] || []).map((r) => r.score))
          : null,
    }));

    return Response.json({
      success: true,
      subscription: {
        hasAccess: subscriptionCheck.hasAccess,
        plan: subscriptionCheck.subscription?.plan || "free",
        status: subscriptionCheck.subscription?.status || "expired",
        remainingDays: subscriptionCheck.remainingDays || 0,
        message: subscriptionCheck.message,
      },
      library: {
        documents: enhancedDocuments,
        flashcards: flashcards,
        quizzes: enhancedQuizzes,
        quizResults: quizResults,
        statistics: stats,
      },
      summary: {
        totalItems: documents.length + flashcards.length + quizzes.length,
        ...stats,
      },
      accessInfo: {
        requestedBy: requestingUserId,
        targetUser: user_id,
        isOwnLibrary: user_id === requestingUserId,
        adminAccess: adminAccess,
      },
    });
  } catch (error) {
    console.error("Error fetching library:", error);
    return Response.json(
      {
        error: "Failed to fetch library data",
        details: error.message,
      },
      { status: 500 },
    );
  }
}
