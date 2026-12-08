using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace BankingAPI.Migrations
{
    /// <inheritdoc />
    public partial class AddTicketAiWorkflow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TicketAiWorkflows",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    SupportTicketId = table.Column<int>(type: "integer", nullable: false),
                    Status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Attempts = table.Column<int>(type: "integer", nullable: false),
                    NextAttemptAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    LeaseExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    LeaseToken = table.Column<Guid>(type: "uuid", nullable: true),
                    LastFailureCategory = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CompletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    SummaryStatus = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    SummaryVersion = table.Column<int>(type: "integer", nullable: false),
                    Summary = table.Column<string>(type: "text", nullable: true),
                    SummaryGeneratedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    SummaryErrorCategory = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    SuggestedResponseStatus = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    SuggestedResponseVersion = table.Column<int>(type: "integer", nullable: false),
                    SuggestedResponseDraft = table.Column<string>(type: "text", nullable: true),
                    SuggestedResponseGeneratedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    SuggestedResponseErrorCategory = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    NbaStatus = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    NbaVersion = table.Column<int>(type: "integer", nullable: false),
                    NbaRecommendationsJson = table.Column<string>(type: "jsonb", nullable: true),
                    NbaGeneratedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    NbaErrorCategory = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TicketAiWorkflows", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TicketAiWorkflows_SupportTickets_SupportTicketId",
                        column: x => x.SupportTicketId,
                        principalTable: "SupportTickets",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TicketAiWorkflows_Status_NextAttemptAt_CreatedAt",
                table: "TicketAiWorkflows",
                columns: new[] { "Status", "NextAttemptAt", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_TicketAiWorkflows_SupportTicketId",
                table: "TicketAiWorkflows",
                column: "SupportTicketId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TicketAiWorkflows");
        }
    }
}
