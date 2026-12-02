package eu.kasify

import org.junit.After
import org.junit.Test
import org.postgresql.ds.PGSimpleDataSource
import java.sql.DriverManager
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The two paths a real database takes on its first Flyway run: an empty one (new install) and one
 * built by hand from the pre-Flyway db.sql + db_geo_seed.sql (existing environments).
 */
class DatabaseMigrationsTest {
    private val user = "postgres"
    private val password = "postgres"
    private val databases = mutableListOf<String>()

    private fun admin(statement: String) {
        DriverManager.getConnection("jdbc:postgresql://localhost:5432/postgres", user, password).use { conn ->
            conn.createStatement().use { it.execute(statement) }
        }
    }

    private fun freshDatabase(name: String): PGSimpleDataSource {
        admin("DROP DATABASE IF EXISTS $name WITH (FORCE)")
        admin("CREATE DATABASE $name")
        databases += name
        return PGSimpleDataSource().apply {
            setURL("jdbc:postgresql://localhost:5432/$name")
            this.user = this@DatabaseMigrationsTest.user
            this.password = this@DatabaseMigrationsTest.password
        }
    }

    private fun PGSimpleDataSource.queryInt(sql: String): Int =
        connection.use { conn ->
            conn.createStatement().use { stmt ->
                stmt.executeQuery(sql).use { rs ->
                    rs.next()
                    rs.getInt(1)
                }
            }
        }

    private fun PGSimpleDataSource.runScript(resource: String) {
        val sql = checkNotNull(javaClass.classLoader.getResource(resource)).readText()
        connection.use { conn -> conn.createStatement().use { it.execute(sql) } }
    }

    @After
    fun dropDatabases() {
        databases.forEach { admin("DROP DATABASE IF EXISTS $it WITH (FORCE)") }
    }

    @Test
    fun `an empty database gets the schema and the geo seed`() {
        val ds = freshDatabase("kasify_migrations_empty")

        val result = DatabaseMigrations.migrate(ds)

        assertTrue(result.migrationsExecuted >= 2)
        assertTrue(ds.queryInt("SELECT count(*) FROM countries") > 200)
        assertTrue(ds.queryInt("SELECT count(*) FROM cities") > 0)
    }

    @Test
    fun `a pre-Flyway database is baselined without re-running the baseline or the seed`() {
        val ds = freshDatabase("kasify_migrations_existing")
        // What existing environments did by hand before Flyway.
        ds.runScript("db/migration/V1__baseline.sql")
        ds.runScript("db/seed/V2__geo_seed.sql")
        val countries = ds.queryInt("SELECT count(*) FROM countries")

        DatabaseMigrations.migrate(ds)

        // V1 and V2 are recorded as the baseline, not executed: the seed isn't inserted twice.
        assertEquals(countries, ds.queryInt("SELECT count(*) FROM countries"))
        assertEquals(
            1,
            ds.queryInt(
                "SELECT count(*) FROM flyway_schema_history " +
                    "WHERE type = 'BASELINE' AND version = '${DatabaseMigrations.BASELINE_VERSION}'",
            ),
        )
        assertEquals(
            0,
            ds.queryInt(
                "SELECT count(*) FROM flyway_schema_history " +
                    "WHERE type = 'SQL' AND version::int <= ${DatabaseMigrations.BASELINE_VERSION}",
            ),
        )
    }
}
