using BankingAPI.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
#nullable disable
namespace BankingAPI.Migrations;
[DbContext(typeof(ApplicationDbContext))]
[Migration("20261215150000_AddTicketAssignmentHistory")]
public partial class AddTicketAssignmentHistory : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "TicketAssignmentHistories", columns: table => new
        {
            Id = table.Column<int>(type: "integer", nullable: false).Annotation("Npgsql:ValueGenerationStrategy", Npgsql.EntityFrameworkCore.PostgreSQL.Metadata.NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
            SupportTicketId = table.Column<int>(type: "integer", nullable: false), ActorUserId = table.Column<int>(type: "integer", nullable: false),
            ActorRole = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false), FromOfficerId = table.Column<int>(type: "integer", nullable: true),
            ToOfficerId = table.Column<int>(type: "integer", nullable: true), Action = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
            Reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false), CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
        }, constraints: table =>
        {
            table.PrimaryKey("PK_TicketAssignmentHistories", x => x.Id);
            table.ForeignKey("FK_TicketAssignmentHistories_AspNetUsers_ActorUserId", x => x.ActorUserId, "AspNetUsers", "Id", onDelete: ReferentialAction.Restrict);
            table.ForeignKey("FK_TicketAssignmentHistories_AspNetUsers_FromOfficerId", x => x.FromOfficerId, "AspNetUsers", "Id", onDelete: ReferentialAction.Restrict);
            table.ForeignKey("FK_TicketAssignmentHistories_AspNetUsers_ToOfficerId", x => x.ToOfficerId, "AspNetUsers", "Id", onDelete: ReferentialAction.Restrict);
            table.ForeignKey("FK_TicketAssignmentHistories_SupportTickets_SupportTicketId", x => x.SupportTicketId, "SupportTickets", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateIndex(name: "IX_TicketAssignmentHistories_ActorUserId", table: "TicketAssignmentHistories", column: "ActorUserId");
        migrationBuilder.CreateIndex(name: "IX_TicketAssignmentHistories_FromOfficerId", table: "TicketAssignmentHistories", column: "FromOfficerId");
        migrationBuilder.CreateIndex(name: "IX_TicketAssignmentHistories_ToOfficerId", table: "TicketAssignmentHistories", column: "ToOfficerId");
        migrationBuilder.CreateIndex(name: "IX_TicketAssignmentHistories_SupportTicketId_CreatedAt", table: "TicketAssignmentHistories", columns: new[] { "SupportTicketId", "CreatedAt" });
    }
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.DropTable(name: "TicketAssignmentHistories");
}
