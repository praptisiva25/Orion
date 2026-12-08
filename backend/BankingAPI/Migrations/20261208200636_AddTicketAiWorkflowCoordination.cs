using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BankingAPI.Migrations
{
    /// <inheritdoc />
    public partial class AddTicketAiWorkflowCoordination : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ActiveStep",
                table: "TicketAiWorkflows",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "ActiveStepLeaseExpiresAt",
                table: "TicketAiWorkflows",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ActiveStepLeaseToken",
                table: "TicketAiWorkflows",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ActiveStepPriorStatus",
                table: "TicketAiWorkflows",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "InputEventSequence",
                table: "TicketAiWorkflows",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "InputMessageHighWatermark",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "InputSnapshotJson",
                table: "TicketAiWorkflows",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "NbaAttempts",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "NbaInputMessageHighWatermark",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "NbaSentimentState",
                table: "TicketAiWorkflows",
                type: "character varying(40)",
                maxLength: 40,
                nullable: false,
                defaultValue: "WaitingForInitial");

            migrationBuilder.AddColumn<int>(
                name: "SuggestedResponseAttempts",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "SuggestedResponseInputMessageHighWatermark",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "SummaryAttempts",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "SummaryInputMessageHighWatermark",
                table: "TicketAiWorkflows",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ActiveStep",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "ActiveStepLeaseExpiresAt",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "ActiveStepLeaseToken",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "ActiveStepPriorStatus",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "InputEventSequence",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "InputMessageHighWatermark",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "InputSnapshotJson",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "NbaAttempts",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "NbaInputMessageHighWatermark",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "NbaSentimentState",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "SuggestedResponseAttempts",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "SuggestedResponseInputMessageHighWatermark",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "SummaryAttempts",
                table: "TicketAiWorkflows");

            migrationBuilder.DropColumn(
                name: "SummaryInputMessageHighWatermark",
                table: "TicketAiWorkflows");
        }
    }
}
