import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function POST(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { quiz_id } = params;
    const { answers } = await request.json();

    if (!answers || !Array.isArray(answers)) {
      return Response.json({ error: 'Answers array is required' }, { status: 400 });
    }

    // Fetch quiz with questions
    const quizResults = await sql`
      SELECT q.*, d.title as document_title
      FROM quizzes_enhanced q
      LEFT JOIN documents d ON q.document_id = d.id
      WHERE q.id = ${quiz_id} AND q.user_id = ${session.user.id}
    `;

    if (quizResults.length === 0) {
      return Response.json({ error: 'Quiz not found' }, { status: 404 });
    }

    const quiz = quizResults[0];
    const questions = quiz.questions; // JSONB array

    if (!questions || !Array.isArray(questions)) {
      return Response.json({ error: 'Invalid quiz structure' }, { status: 400 });
    }

    // Grade the quiz
    let correctAnswers = 0;
    const gradedAnswers = answers.map((userAnswer, index) => {
      const question = questions[index];
      if (!question) {
        return {
          questionIndex: index,
          userAnswer: userAnswer,
          correct: false,
          correctAnswer: null,
          explanation: 'Question not found'
        };
      }

      // Normalize answers for comparison (trim and lowercase)
      const normalizedUserAnswer = (userAnswer || '').toString().trim().toLowerCase();
      const normalizedCorrectAnswer = (question.correct_answer || '').toString().trim().toLowerCase();
      
      const isCorrect = normalizedUserAnswer === normalizedCorrectAnswer;
      if (isCorrect) {
        correctAnswers++;
      }

      return {
        questionIndex: index,
        questionText: question.question,
        questionType: question.type,
        userAnswer: userAnswer,
        correctAnswer: question.correct_answer,
        correct: isCorrect,
        explanation: question.explanation || 'No explanation provided',
        options: question.options || null
      };
    });

    // Calculate score percentage
    const totalQuestions = questions.length;
    const scorePercentage = Math.round((correctAnswers / totalQuestions) * 100);

    // Save quiz result
    const quizResultData = await sql`
      INSERT INTO quiz_results (
        quiz_id, 
        user_id, 
        score, 
        answers
      )
      VALUES (
        ${quiz_id}, 
        ${session.user.id}, 
        ${scorePercentage}, 
        ${JSON.stringify(gradedAnswers)}
      )
      RETURNING *
    `;

    const quizResult = quizResultData[0];

    // Update user stats
    await sql`
      INSERT INTO user_stats (user_id, total_quizzes_taken, average_quiz_score)
      VALUES (${session.user.id}, 1, ${scorePercentage})
      ON CONFLICT (user_id) 
      DO UPDATE SET 
        total_quizzes_taken = user_stats.total_quizzes_taken + 1,
        average_quiz_score = (
          (user_stats.average_quiz_score * user_stats.total_quizzes_taken + ${scorePercentage}) / 
          (user_stats.total_quizzes_taken + 1)
        ),
        last_activity_date = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `;

    // Prepare performance feedback
    let performanceLevel = '';
    let feedback = '';
    
    if (scorePercentage >= 90) {
      performanceLevel = 'Excellent';
      feedback = 'Outstanding performance! You have mastered this material.';
    } else if (scorePercentage >= 80) {
      performanceLevel = 'Very Good';
      feedback = 'Great job! You have a strong understanding of the material.';
    } else if (scorePercentage >= 70) {
      performanceLevel = 'Good';
      feedback = 'Good work! Review the areas you missed to improve further.';
    } else if (scorePercentage >= 60) {
      performanceLevel = 'Fair';
      feedback = 'You have a basic understanding. Consider reviewing the material more thoroughly.';
    } else {
      performanceLevel = 'Needs Improvement';
      feedback = 'Consider reviewing the source material and practicing more before retaking.';
    }

    return Response.json({
      success: true,
      result: {
        id: quizResult.id,
        quizId: quiz_id,
        quizTitle: quiz.title,
        documentTitle: quiz.document_title,
        score: scorePercentage,
        correctAnswers: correctAnswers,
        totalQuestions: totalQuestions,
        performanceLevel: performanceLevel,
        feedback: feedback,
        gradedAnswers: gradedAnswers,
        completedAt: quizResult.created_at
      },
      summary: {
        passed: scorePercentage >= 70, // Assume 70% is passing
        timeToComplete: null, // Could be calculated if start time was tracked
        questionsCorrect: correctAnswers,
        questionsIncorrect: totalQuestions - correctAnswers,
        accuracy: `${correctAnswers}/${totalQuestions}`
      },
      message: `Quiz completed! You scored ${scorePercentage}% (${correctAnswers}/${totalQuestions}).`
    });

  } catch (error) {
    console.error('Error submitting quiz:', error);
    return Response.json({ 
      error: 'Failed to submit quiz',
      details: error.message 
    }, { status: 500 });
  }
}