using BankingAPI.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
#nullable disable
namespace BankingAPI.Migrations;
[DbContext(typeof(ApplicationDbContext))]
[Migration("20261212120000_AddTicketDepartmentsAndOfficerAssignments")]
public partial class AddTicketDepartmentsAndOfficerAssignments : Migration
{
 protected override void Up(MigrationBuilder migrationBuilder)
 {
  migrationBuilder.AddColumn<string>(name: "Department", table: "SupportTickets", type: "character varying(50)", maxLength: 50, nullable: false, defaultValue: "General Support");
  migrationBuilder.CreateTable(name: "OfficerDepartments", columns: table => new { OfficerId = table.Column<int>(type: "integer", nullable: false), Department = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false) }, constraints: table => { table.PrimaryKey("PK_OfficerDepartments", x => new { x.OfficerId, x.Department }); table.ForeignKey(name: "FK_OfficerDepartments_AspNetUsers_OfficerId", column: x => x.OfficerId, principalTable: "AspNetUsers", principalColumn: "Id", onDelete: ReferentialAction.Cascade); });
  migrationBuilder.CreateIndex(name: "IX_OfficerDepartments_Department", table: "OfficerDepartments", column: "Department");
  migrationBuilder.CreateIndex(name: "IX_SupportTickets_Department_Status", table: "SupportTickets", columns: new[] { "Department", "Status" });
  migrationBuilder.Sql(@"INSERT INTO ""OfficerDepartments"" (""OfficerId"", ""Department"") SELECT ur.""UserId"", 'General Support' FROM ""AspNetUserRoles"" ur INNER JOIN ""AspNetRoles"" r ON r.""Id"" = ur.""RoleId"" WHERE r.""NormalizedName"" = 'OFFICER' ON CONFLICT DO NOTHING;");
 }
 protected override void Down(MigrationBuilder migrationBuilder)
 {
  migrationBuilder.DropTable(name: "OfficerDepartments");
  migrationBuilder.DropIndex(name: "IX_SupportTickets_Department_Status", table: "SupportTickets");
  migrationBuilder.DropColumn(name: "Department", table: "SupportTickets");
 }
}
