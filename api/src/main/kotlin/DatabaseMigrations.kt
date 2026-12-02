package eu.kasify

import io.github.oshai.kotlinlogging.KotlinLogging
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.output.MigrateResult
import javax.sql.DataSource

private val logger = KotlinLogging.logger {}

/**
 * Applies the SQL migrations in `src/main/resources/db/` with Flyway.
 *
 * - `db/migration`: the schema (`V1__baseline.sql` and every later change).
 * - `db/seed`: reference data (`V2__geo_seed.sql`). Versions are shared with `db/migration`, so a
 *   new file in either folder takes the next free number.
 *
 * A database that already holds Kasify's schema but has no Flyway history (created by hand from the
 * old `db.sql` + `db_geo_seed.sql`) is baselined at [BASELINE_VERSION] on the first run: V1 and V2
 * are recorded as applied without running, and only later migrations run.
 */
object DatabaseMigrations {
    const val SCHEMA_LOCATION = "classpath:db/migration"
    const val SEED_LOCATION = "classpath:db/seed"

    /** The last version that pre-Flyway databases already contain (schema + geo seed). */
    const val BASELINE_VERSION = "2"

    /**
     * Migrates [dataSource] to the latest version. [includeSeedData] is false only in tests, which
     * build the schema on every test and insert the few reference rows they need themselves.
     */
    fun migrate(
        dataSource: DataSource,
        includeSeedData: Boolean = true,
    ): MigrateResult {
        val locations = if (includeSeedData) arrayOf(SCHEMA_LOCATION, SEED_LOCATION) else arrayOf(SCHEMA_LOCATION)
        val result =
            Flyway
                .configure()
                .dataSource(dataSource)
                .locations(*locations)
                .baselineOnMigrate(true)
                .baselineVersion(BASELINE_VERSION)
                .baselineDescription("Pre-Flyway schema (db.sql + db_geo_seed.sql)")
                .validateMigrationNaming(true)
                .load()
                .migrate()
        logger.info {
            "Database migrations: ${result.migrationsExecuted} applied, " +
                "schema at version ${result.targetSchemaVersion ?: result.initialSchemaVersion}"
        }
        return result
    }
}
