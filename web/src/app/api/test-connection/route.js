import sql from "@/app/api/utils/sql";
import { auth } from "@/auth";

export async function GET(request) {
  try {
    // Test database connection
    const testQuery = await sql`SELECT NOW() as current_time, version() as pg_version`;
    
    // Test authentication
    const session = await auth();
    
    // Test table existence
    const tableTests = await sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('profiles', 'documents', 'flashcards_qa', 'quizzes_enhanced', 'quiz_results', 'subscriptions')
      ORDER BY table_name
    `;

    // Count existing records (for non-empty tables)
    const [documentCount, userCount] = await Promise.all([
      sql`SELECT COUNT(*) as count FROM documents`,
      sql`SELECT COUNT(*) as count FROM auth_users`
    ]);

    return Response.json({
      success: true,
      message: 'Database connection test successful!',
      connection: {
        status: 'Connected',
        currentTime: testQuery[0].current_time,
        postgresVersion: testQuery[0].pg_version
      },
      authentication: {
        status: session ? 'Authenticated' : 'Not authenticated',
        user: session?.user || null
      },
      tables: {
        created: tableTests.map(t => t.table_name),
        missing: ['profiles', 'documents', 'flashcards_qa', 'quizzes_enhanced', 'quiz_results', 'subscriptions']
          .filter(table => !tableTests.find(t => t.table_name === table))
      },
      data: {
        totalDocuments: parseInt(documentCount[0].count),
        totalUsers: parseInt(userCount[0].count)
      },
      endpoints: {
        available: [
          'POST /api/upload-document - Upload a document',
          'POST /api/generate-summary - Generate AI summary',
          'POST /api/generate-flashcards - Generate flashcards',
          'POST /api/generate-quiz - Generate quiz',
          'GET /api/library/[user_id] - Fetch user library',
          'GET /api/subscriptions/[user_id] - Fetch subscription',
          'POST /api/quizzes/[quiz_id]/submit - Submit quiz answers',
          'GET /api/test-connection - This endpoint'
        ]
      }
    });

  } catch (error) {
    console.error('Database connection test failed:', error);
    
    return Response.json({
      success: false,
      message: 'Database connection test failed',
      error: error.message,
      details: {
        errorType: error.constructor.name,
        errorCode: error.code || 'Unknown',
        hint: 'Check database credentials and connection settings'
      }
    }, { status: 500 });
  }
}