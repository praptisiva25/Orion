using BankingAPI.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BankingAPI.Migrations;

[DbContext(typeof(ApplicationDbContext))]
[Migration("20261215170000_AddTicketMessageAttachments")]
public partial class AddTicketMessageAttachments : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "TicketMessageAttachments",
            columns: table => new
            {
                Id = table.Column<int>(type: "integer", nullable: false)
                    .Annotation("Npgsql:ValueGenerationStrategy", Npgsql.EntityFrameworkCore.PostgreSQL.Metadata.NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                TicketMessageId = table.Column<int>(type: "integer", nullable: false),
                FileName = table.Column<string>(type: "character varying(180)", maxLength: 180, nullable: false),
                ContentType = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                SizeBytes = table.Column<long>(type: "bigint", nullable: false),
                StorageProvider = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                StorageKey = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_TicketMessageAttachments", x => x.Id);
                table.ForeignKey(
                    name: "FK_TicketMessageAttachments_TicketMessages_TicketMessageId",
                    column: x => x.TicketMessageId,
                    principalTable: "TicketMessages",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_TicketMessageAttachments_TicketMessageId",
            table: "TicketMessageAttachments",
            column: "TicketMessageId");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "TicketMessageAttachments");
    }
}