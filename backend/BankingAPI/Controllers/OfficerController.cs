
using BankingAPI.DTOs.Admin;
using BankingAPI.Data;
using BankingAPI.Models;
using BankingAPI.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace BankingAPI.Controllers;

[ApiController]
[Route("api/admin/officers")]
[Authorize(Roles = "Admin")]
public class OfficerController : ControllerBase
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly AuditLogService _auditLog;
    private readonly ApplicationDbContext _db;

    public OfficerController(
        UserManager<ApplicationUser> userManager,
        AuditLogService auditLog,
        ApplicationDbContext db)
    {
        _userManager = userManager;
        _auditLog = auditLog;
        _db = db;
    }

    [HttpPost]
    public async Task<IActionResult> CreateOfficer(
        CreateOfficerRequestDto request)
    {
        var departments = request.Departments?.Distinct(StringComparer.Ordinal).ToList() ?? new List<string>();
        if (departments.Count == 0 || departments.Any(department => !SupportDepartmentCatalog.All.Contains(department))) return BadRequest(new { message = "Select at least one valid department." });
        var existingUser = await _userManager.FindByEmailAsync(request.Email);

        if (existingUser != null)
        {
            return BadRequest("An account with this email already exists.");
        }

        var officer = new ApplicationUser
        {
            UserName = request.Email,
            Email = request.Email,
            FullName = request.FullName,
            EmailConfirmed = false,
            IsActive = true
        };

        await using var transaction = await _db.Database.BeginTransactionAsync();
        var result = await _userManager.CreateAsync(
            officer,
            request.Password
        );

        if (!result.Succeeded)
        {
            return BadRequest(result.Errors.Select(e => e.Description));
        }

        var roleResult = await _userManager.AddToRoleAsync(
            officer,
            "Officer"
        );

        if (!roleResult.Succeeded)
        {
            await transaction.RollbackAsync();

            return BadRequest(
                roleResult.Errors.Select(e => e.Description)
            );
        }

        _db.OfficerDepartments.AddRange(departments.Select(department => new OfficerDepartment { OfficerId = officer.Id, Department = department }));
        await _db.SaveChangesAsync();
        await _auditLog.LogAsync(
            int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!),
            "Officer Created",
            "ApplicationUser",
            officer.Id,
            $"Admin created officer account for {officer.Email}."
        );
        await transaction.CommitAsync();

        return Ok(new
        {
            message = "Officer account created successfully.",
            officerId = officer.Id,
            fullName = officer.FullName,
            email = officer.Email,
            role = "Officer"
        });
    }

    [HttpPost("admins")]
    public async Task<IActionResult> CreateAdmin(CreateAdminRequestDto request)
    {
        var email = request.Email.Trim();
        if (await _userManager.FindByEmailAsync(email) is not null)
            return BadRequest(new { message = "An account with this email already exists." });
        var admin = new ApplicationUser { UserName = email, Email = email, FullName = request.FullName.Trim(), EmailConfirmed = false, IsActive = true };
        await using var transaction = await _db.Database.BeginTransactionAsync();
        var created = await _userManager.CreateAsync(admin, request.Password);
        if (!created.Succeeded) return BadRequest(new { message = string.Join(" ", created.Errors.Select(error => error.Description)) });
        var role = await _userManager.AddToRoleAsync(admin, "Admin");
        if (!role.Succeeded) return BadRequest(new { message = string.Join(" ", role.Errors.Select(error => error.Description)) });
        await _auditLog.LogAsync(int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), "Admin Created", "ApplicationUser", admin.Id, $"Admin created administrator account for {admin.Email}.");
        await transaction.CommitAsync();
        return Ok(new { message = "Admin account created successfully.", adminId = admin.Id, fullName = admin.FullName, email = admin.Email, role = "Admin" });
    }

    [HttpGet]
    public async Task<IActionResult> GetOfficers()
    {
        var officers = await _userManager.GetUsersInRoleAsync("Officer");
        var ids = officers.Select(officer => officer.Id).ToArray();
        var memberships = await _db.OfficerDepartments.AsNoTracking().Where(item => ids.Contains(item.OfficerId)).ToListAsync();
        return Ok(officers.Select(officer => new { officer.Id, officer.FullName, officer.Email, officer.IsActive, officer.CreatedAt, Departments = memberships.Where(item => item.OfficerId == officer.Id).Select(item => item.Department).OrderBy(item => item).ToList() }).ToList());
    }

    [HttpGet("admins")]
    public async Task<IActionResult> GetAdmins()
    {
        var admins = await _userManager.GetUsersInRoleAsync("Admin");
        return Ok(admins
            .OrderBy(admin => admin.FullName)
            .Select(admin => new
            {
                admin.Id,
                admin.FullName,
                admin.Email,
                admin.IsActive,
                admin.CreatedAt
            })
            .ToList());
    }

    [HttpPut("{id:int}/departments")]
    public async Task<IActionResult> UpdateOfficerDepartments(int id, UpdateOfficerDepartmentsRequestDto request)
    {
        var officer = await _userManager.FindByIdAsync(id.ToString());
        if (officer == null || !await _userManager.IsInRoleAsync(officer, "Officer")) return NotFound(new { message = "Officer not found." });
        var departments = request.Departments?.Distinct(StringComparer.Ordinal).ToList() ?? new List<string>();
        if (departments.Count == 0 || departments.Any(department => !SupportDepartmentCatalog.All.Contains(department))) return BadRequest(new { message = "Select at least one valid department." });
        await using var transaction = await _db.Database.BeginTransactionAsync();
        var current = await _db.OfficerDepartments.Where(item => item.OfficerId == id).ToListAsync();
        var departmentsToRemove = current.Where(item => !departments.Contains(item.Department)).ToList();
        var currentDepartments = current.Select(item => item.Department).ToHashSet(StringComparer.Ordinal);
        _db.OfficerDepartments.RemoveRange(departmentsToRemove);
        _db.OfficerDepartments.AddRange(departments.Where(department => !currentDepartments.Contains(department))
            .Select(department => new OfficerDepartment { OfficerId = id, Department = department }));
        await _db.SaveChangesAsync();
        await _auditLog.LogAsync(int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), "Officer Departments Updated", "ApplicationUser", id, $"Admin updated departments for Officer {officer.Email}.");
        await transaction.CommitAsync();
        return Ok(new { message = "Officer departments updated successfully.", officerId = id, departments });
    }

    [HttpPut("{id:int}/status")]
    public async Task<IActionResult> UpdateOfficerStatus(
        int id,
        [FromQuery] bool isActive)
    {
        var officer = await _userManager.FindByIdAsync(id.ToString());
        
        if (officer == null || !await _userManager.IsInRoleAsync(officer, "Officer"))
        {
            return NotFound("Officer not found.");
        }
        
        if (officer.IsActive == isActive)
        {
            return BadRequest("Officer already has this status.");
        }
        
        await using var transaction = await _db.Database.BeginTransactionAsync();
        officer.IsActive = isActive;

        var result = await _userManager.UpdateAsync(officer);
        if (!result.Succeeded)
        {
            return BadRequest(result.Errors.Select(e => e.Description));
        }
        
        var adminId = int.Parse(
        User.FindFirstValue(ClaimTypes.NameIdentifier)!
        );
        
        await _auditLog.LogAsync(
            adminId,
            isActive ? "Officer Activated" : "Officer Deactivated",
            "ApplicationUser",
            officer.Id,
            $"Admin changed officer status to {(isActive ? "Active" : "Inactive")}."
        );
        await transaction.CommitAsync();
        
        return Ok(new
        {
            message = $"Officer {(isActive ? "activated" : "deactivated")} successfully.",
            officerId = officer.Id,
            isActive = officer.IsActive
        });
    }
}
