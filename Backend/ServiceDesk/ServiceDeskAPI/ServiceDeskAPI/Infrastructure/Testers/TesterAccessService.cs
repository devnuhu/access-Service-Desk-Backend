using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Application.Interfaces;
using ServiceDeskAPI.Domain;
using ServiceDeskAPI.Domain.Entities;
using ServiceDeskAPI.Domain.Enums;
using ServiceDeskAPI.Domain.Organisation;
using ServiceDeskAPI.Infrastructure.Audit;
using ServiceDeskAPI.Infrastructure.Persistence;
using ServiceDeskAPI.Infrastructure.Services;

namespace ServiceDeskAPI.Infrastructure.Testers
{
    /// <summary>
    /// The staging switch for the tester role switcher. On only when TesterAccess:Enabled is true and the environment is Development or
    /// listed in TesterAccess:AllowedEnvironments (comma separated). Never in Production. TesterAccess:AllowDisplaceRealStaff (default false)
    /// lets a tester take a head, HOD or admin place that a real person holds; it is handed back afterwards.
    /// </summary>
    public sealed class TesterAccessGate
    {
        public bool Enabled { get; }
        public bool AllowDisplaceRealStaff { get; }

        public TesterAccessGate(bool enabled, bool allowDisplaceRealStaff)
        {
            Enabled = enabled;
            AllowDisplaceRealStaff = enabled && allowDisplaceRealStaff;
        }

        public TesterAccessGate(IConfiguration configuration, IHostEnvironment environment)
        {
            var on = string.Equals(configuration["TesterAccess:Enabled"], "true", StringComparison.OrdinalIgnoreCase);
            var name = environment.EnvironmentName ?? string.Empty;
            var allowed = (configuration["TesterAccess:AllowedEnvironments"] ?? string.Empty)
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var listed = allowed.Any(a => string.Equals(a, name, StringComparison.OrdinalIgnoreCase));
            Enabled = on && !string.Equals(name, "Production", StringComparison.OrdinalIgnoreCase) && (environment.IsDevelopment() || listed);
            AllowDisplaceRealStaff = Enabled && string.Equals(configuration["TesterAccess:AllowDisplaceRealStaff"], "true", StringComparison.OrdinalIgnoreCase);
        }
    }

    public sealed record TesterResult<T>(bool Success, int Status, string Message, T? Data)
    {
        public static TesterResult<T> Ok(T data, string message) => new(true, 200, message, data);
        public static TesterResult<T> Fail(int status, string message) => new(false, status, message, default);
    }

    /// <summary>One role a Super Admin can tick: key, wording, the role it gives and where.</summary>
    public class TesterOptionDto
    {
        public string Key { get; set; } = string.Empty;
        public string Label { get; set; } = string.Empty;
        /// <summary>CaseWorker, HeadOfUnit, HOD or DepartmentAdmin.</summary>
        public string Role { get; set; } = string.Empty;
        public Guid? DepartmentId { get; set; }
        public string? DepartmentName { get; set; }
        public Guid? UnitId { get; set; }
        public string? UnitName { get; set; }
    }

    public class TesterDto
    {
        public Guid UserId { get; set; }
        public string UserName { get; set; } = string.Empty;
        public string? FullName { get; set; }
        public List<string> Keys { get; set; } = new();
        public string CurrentKey { get; set; } = "own";
        public string CurrentLabel { get; set; } = string.Empty;
        public DateTime EnabledAt { get; set; }
    }

    public class SaveTesterRequest
    {
        public Guid UserId { get; set; }
        /// <summary>The roles to tick (keys from GET tester-access/options). Replaces the earlier ticks.</summary>
        public List<string>? Keys { get; set; }
    }

    public class SwitchTesterRequest
    {
        /// <summary>"own" or one of the ticked keys.</summary>
        public string? Key { get; set; }
    }

    public class TesterChoiceDto
    {
        public string Key { get; set; } = string.Empty;
        public string Label { get; set; } = string.Empty;
        public string Role { get; set; } = string.Empty;
        public bool Current { get; set; }
        /// <summary>Why this choice cannot be taken now (a real person holds the place), or null.</summary>
        public string? BlockedReason { get; set; }
    }

    /// <summary>What the header dropdown needs. Available: the switcher is on in this environment. IsTester: this person is set up.</summary>
    public class TesterMeDto
    {
        public bool Available { get; set; }
        public bool IsTester { get; set; }
        public string CurrentKey { get; set; } = "own";
        public string CurrentLabel { get; set; } = string.Empty;
        public List<TesterChoiceDto> Choices { get; set; } = new();
    }

    public interface ITesterAccessService
    {
        Task<List<TesterOptionDto>> OptionsAsync();
        Task<List<TesterDto>> ListAsync();
        Task<TesterResult<TesterDto>> SaveAsync(SaveTesterRequest request, Guid actorUserId);
        Task<TesterResult<string>> DisableAsync(Guid userId, Guid actorUserId);
        Task<TesterMeDto> MeAsync(Guid userId);
        Task<TesterResult<TesterMeDto>> SwitchAsync(Guid userId, string? key);
    }

    /// <summary>
    /// Lets a tester act as a case worker, head of unit, Head of Department or Department Admin of the real units, on their own AD account.
    /// It changes the real structure through the organisation service (so every unit rule and the role sync still apply) and puts it back when
    /// the tester switches away. A tester must work in no unit to start with. Places held by real staff are never taken unless the gate allows it.
    /// </summary>
    public sealed class TesterAccessService : ITesterAccessService
    {
        public const string Own = "own";
        private const string NotOn = "The tester switcher is not switched on in this environment.";

        private enum Kind { Case, Head, Hod, Admin }
        private sealed record Target(Kind Kind, Guid Id);

        private sealed class Saved
        {
            public string Kind { get; set; } = string.Empty;
            public Guid? UnitId { get; set; }
            public Guid? DepartmentId { get; set; }
            public Guid? PreviousHeadId { get; set; }
            public Guid? PreviousHodId { get; set; }
            public Guid? PreviousAdminId { get; set; }
        }

        private readonly AppDbContext _db;
        private readonly IOrganisationService _org;
        private readonly IAuditService _audit;
        private readonly IHttpContextAccessor _http;
        private readonly TesterAccessGate _gate;
        private readonly ILogger<TesterAccessService> _logger;

        public TesterAccessService(AppDbContext db, IOrganisationService org, IAuditService audit, IHttpContextAccessor http, TesterAccessGate gate,
            ILogger<TesterAccessService> logger)
        {
            _db = db;
            _org = org;
            _audit = audit;
            _http = http;
            _gate = gate;
            _logger = logger;
        }

        // ---------------- keys and the catalogue ----------------

        private static string KeyOf(Kind kind, Guid id) => kind.ToString().ToLowerInvariant() + ":" + id.ToString("D");

        private static Target? Parse(string? key)
        {
            var text = (key ?? string.Empty).Trim();
            var colon = text.IndexOf(':');
            if (colon <= 0) return null;
            if (!Guid.TryParse(text.Substring(colon + 1), out var id)) return null;
            var word = text.Substring(0, colon).ToLowerInvariant();
            if (word == "case") return new Target(Kind.Case, id);
            if (word == "head") return new Target(Kind.Head, id);
            if (word == "hod") return new Target(Kind.Hod, id);
            if (word == "admin") return new Target(Kind.Admin, id);
            return null;
        }

        private static List<string> SplitKeys(string? keys) =>
            (keys ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

        public async Task<List<TesterOptionDto>> OptionsAsync()
        {
            var rows = await _db.Departments.AsNoTracking().Where(d => d.IsActive).OrderBy(d => d.Name)
                .Select(d => new { d.Id, d.Name, Units = d.Units.Where(u => u.IsActive).OrderBy(u => u.Name).Select(u => new { u.Id, u.Name }).ToList() })
                .ToListAsync();
            var list = new List<TesterOptionDto>();
            foreach (var d in rows)
            {
                list.Add(new TesterOptionDto
                {
                    Key = KeyOf(Kind.Hod, d.Id), Role = AppRoles.HOD, Label = "Head of Department, " + d.Name,
                    DepartmentId = d.Id, DepartmentName = d.Name
                });
                foreach (var u in d.Units)
                {
                    list.Add(new TesterOptionDto
                    {
                        Key = KeyOf(Kind.Case, u.Id), Role = AppRoles.CaseWorker, Label = "Case Worker, " + u.Name + " (" + d.Name + ")",
                        DepartmentId = d.Id, DepartmentName = d.Name, UnitId = u.Id, UnitName = u.Name
                    });
                    list.Add(new TesterOptionDto
                    {
                        Key = KeyOf(Kind.Head, u.Id), Role = AppRoles.HeadOfUnit, Label = "Head of Unit, " + u.Name + " (" + d.Name + ")",
                        DepartmentId = d.Id, DepartmentName = d.Name, UnitId = u.Id, UnitName = u.Name
                    });
                    list.Add(new TesterOptionDto
                    {
                        Key = KeyOf(Kind.Admin, u.Id), Role = AppRoles.DepartmentAdmin,
                        Label = "Department Admin, " + d.Name + " (heads " + u.Name + ")",
                        DepartmentId = d.Id, DepartmentName = d.Name, UnitId = u.Id, UnitName = u.Name
                    });
                }
            }
            return list;
        }

        private static string LabelOf(List<TesterOptionDto> catalogue, string key)
        {
            if (string.Equals(key, Own, StringComparison.OrdinalIgnoreCase)) return "My own role (Requester)";
            return catalogue.FirstOrDefault(o => string.Equals(o.Key, key, StringComparison.OrdinalIgnoreCase))?.Label ?? key;
        }

        // ---------------- reading ----------------

        public async Task<List<TesterDto>> ListAsync()
        {
            var rows = await _db.TesterAccesses.AsNoTracking().Where(t => t.IsEnabled).OrderBy(t => t.EnabledAt).ToListAsync();
            var ids = rows.Select(r => r.UserId).ToList();
            var users = await _db.Users.AsNoTracking().Where(u => ids.Contains(u.Id))
                .Select(u => new { u.Id, u.UserName, u.FullName }).ToListAsync();
            var catalogue = await OptionsAsync();
            var result = new List<TesterDto>();
            foreach (var r in rows)
            {
                var u = users.FirstOrDefault(x => x.Id == r.UserId);
                result.Add(new TesterDto
                {
                    UserId = r.UserId, UserName = u?.UserName ?? string.Empty, FullName = u?.FullName,
                    Keys = SplitKeys(r.Keys), CurrentKey = r.CurrentKey, CurrentLabel = LabelOf(catalogue, r.CurrentKey), EnabledAt = r.EnabledAt
                });
            }
            return result;
        }

        public async Task<TesterMeDto> MeAsync(Guid userId)
        {
            var me = new TesterMeDto { Available = _gate.Enabled, CurrentKey = Own, CurrentLabel = LabelOf(new List<TesterOptionDto>(), Own) };
            if (!_gate.Enabled) return me;
            var row = await _db.TesterAccesses.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == userId && t.IsEnabled);
            if (row == null) return me;

            me.IsTester = true;
            me.CurrentKey = row.CurrentKey;
            var catalogue = await OptionsAsync();
            me.CurrentLabel = LabelOf(catalogue, row.CurrentKey);
            me.Choices.Add(new TesterChoiceDto
            {
                Key = Own, Label = LabelOf(catalogue, Own), Role = AppRoles.Requester,
                Current = string.Equals(row.CurrentKey, Own, StringComparison.OrdinalIgnoreCase)
            });
            var ticked = SplitKeys(row.Keys);
            foreach (var option in catalogue.Where(o => ticked.Contains(o.Key, StringComparer.OrdinalIgnoreCase)))
            {
                var current = string.Equals(row.CurrentKey, option.Key, StringComparison.OrdinalIgnoreCase);
                me.Choices.Add(new TesterChoiceDto
                {
                    Key = option.Key, Label = option.Label, Role = option.Role, Current = current,
                    BlockedReason = current ? null : await ChoiceBlockAsync(option, userId)
                });
            }
            return me;
        }

        private async Task<string?> ChoiceBlockAsync(TesterOptionDto option, Guid testerId)
        {
            var target = Parse(option.Key);
            if (target == null) return null;
            if (target.Kind == Kind.Head)
            {
                var unit = await _db.Units.AsNoTracking().Where(u => u.Id == target.Id).Select(u => new { u.Name, u.HeadUserId }).FirstOrDefaultAsync();
                return unit == null ? null : await BlockedAsync(unit.HeadUserId, testerId, "head of " + unit.Name);
            }
            if (target.Kind == Kind.Hod)
            {
                var dept = await _db.Departments.AsNoTracking().Where(d => d.Id == target.Id).Select(d => new { d.Name, d.HodUserId }).FirstOrDefaultAsync();
                return dept == null ? null : await BlockedAsync(dept.HodUserId, testerId, "Head of Department of " + dept.Name);
            }
            if (target.Kind == Kind.Admin)
            {
                var unit = await _db.Units.AsNoTracking().Where(u => u.Id == target.Id)
                    .Select(u => new { u.Name, u.HeadUserId, DepartmentName = u.Department!.Name, AdminUserId = u.Department.AdminUserId }).FirstOrDefaultAsync();
                if (unit == null) return null;
                return await BlockedAsync(unit.AdminUserId, testerId, "Department Admin of " + unit.DepartmentName)
                    ?? await BlockedAsync(unit.HeadUserId, testerId, "head of " + unit.Name);
            }
            return null;
        }

        // ---------------- set up and remove testers (Super Admin) ----------------

        public async Task<TesterResult<TesterDto>> SaveAsync(SaveTesterRequest request, Guid actorUserId)
        {
            if (!_gate.Enabled) return TesterResult<TesterDto>.Fail(409, NotOn);
            var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == request.UserId);
            if (user == null) return TesterResult<TesterDto>.Fail(404, "Person not found.");
            if (!user.IsActive) return TesterResult<TesterDto>.Fail(400, DisplayName(user.FullName, user.UserName) + " is blocked.");

            var catalogue = await OptionsAsync();
            var chosen = new List<string>();
            foreach (var raw in request.Keys ?? new List<string>())
            {
                var text = (raw ?? string.Empty).Trim();
                if (text.Length == 0 || string.Equals(text, Own, StringComparison.OrdinalIgnoreCase)) continue;
                var option = catalogue.FirstOrDefault(o => string.Equals(o.Key, text, StringComparison.OrdinalIgnoreCase));
                if (option == null) return TesterResult<TesterDto>.Fail(400, "One of the ticked roles is not available. A unit or department may be switched off.");
                if (!chosen.Contains(option.Key)) chosen.Add(option.Key);
            }
            if (chosen.Count == 0) return TesterResult<TesterDto>.Fail(400, "Tick at least one role.");
            if (await IsSuperAdminAsync(user.Id)) return TesterResult<TesterDto>.Fail(400, "A Super Admin cannot be a tester.");

            var existing = await _db.TesterAccesses.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == user.Id);
            var wasTester = existing != null && existing.IsEnabled;
            if (!wasTester)
            {
                var held = await StructureHeldAsync(user.Id);
                if (held != null)
                    return TesterResult<TesterDto>.Fail(400, DisplayName(user.FullName, user.UserName) + " is already " + held
                        + ". Choose someone who works in no unit, or take them out of it first.");
            }
            else if (!string.Equals(existing!.CurrentKey, Own, StringComparison.OrdinalIgnoreCase)
                     && !chosen.Contains(existing.CurrentKey, StringComparer.OrdinalIgnoreCase))
            {
                var back = await ReturnToOwnAsync(user.Id, user.UserName);
                if (!back.Success) return TesterResult<TesterDto>.Fail(back.Status, back.Message);
            }

            var row = await _db.TesterAccesses.FirstOrDefaultAsync(t => t.UserId == user.Id);
            var now = DateTime.UtcNow;
            if (row == null)
            {
                row = new TesterAccess { Id = Guid.NewGuid(), UserId = user.Id, EnabledAt = now, EnabledByUserId = actorUserId };
                _db.TesterAccesses.Add(row);
            }
            else if (!row.IsEnabled)
            {
                row.EnabledAt = now;
                row.EnabledByUserId = actorUserId;
                row.DisabledAt = null;
            }
            var before = wasTester ? "ticked: " + row.Keys : "not a tester";
            row.IsEnabled = true;
            row.Keys = string.Join(",", chosen);
            row.UpdatedAt = now;
            if (!wasTester) { row.CurrentKey = Own; row.SavedJson = null; }
            StageAudit(row, user.UserName, before, "ticked: " + row.Keys);
            await _db.SaveChangesAsync();

            var dto = new TesterDto
            {
                UserId = user.Id, UserName = user.UserName ?? string.Empty, FullName = user.FullName, Keys = chosen,
                CurrentKey = row.CurrentKey, CurrentLabel = LabelOf(catalogue, row.CurrentKey), EnabledAt = row.EnabledAt
            };
            return TesterResult<TesterDto>.Ok(dto, DisplayName(user.FullName, user.UserName) + " can now switch between the ticked roles.");
        }

        public async Task<TesterResult<string>> DisableAsync(Guid userId, Guid actorUserId)
        {
            var existing = await _db.TesterAccesses.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == userId && t.IsEnabled);
            if (existing == null) return TesterResult<string>.Fail(404, "That person is not a tester.");
            var userName = await _db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.UserName).FirstOrDefaultAsync();

            var back = await ReturnToOwnAsync(userId, userName);
            if (!back.Success) return back;

            var row = await _db.TesterAccesses.FirstAsync(t => t.UserId == userId);
            row.IsEnabled = false;
            row.DisabledAt = DateTime.UtcNow;
            row.CurrentKey = Own;
            row.SavedJson = null;
            row.UpdatedAt = DateTime.UtcNow;
            StageAudit(row, userName, "tester", "not a tester");
            await _db.SaveChangesAsync();
            return TesterResult<string>.Ok(string.Empty, "Tester removed. Their place in the units is back to normal.");
        }

        // ---------------- switching ----------------

        public async Task<TesterResult<TesterMeDto>> SwitchAsync(Guid userId, string? key)
        {
            if (!_gate.Enabled) return TesterResult<TesterMeDto>.Fail(409, NotOn);
            var row = await _db.TesterAccesses.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == userId && t.IsEnabled);
            if (row == null) return TesterResult<TesterMeDto>.Fail(403, "You are not set up as a tester.");

            var wanted = (key ?? string.Empty).Trim();
            if (wanted.Length == 0) return TesterResult<TesterMeDto>.Fail(400, "Choose a role.");
            var wantsOwn = string.Equals(wanted, Own, StringComparison.OrdinalIgnoreCase);
            Target? target = null;
            if (wantsOwn) wanted = Own;
            else
            {
                var ticked = SplitKeys(row.Keys);
                var match = ticked.FirstOrDefault(k => string.Equals(k, wanted, StringComparison.OrdinalIgnoreCase));
                if (match == null) return TesterResult<TesterMeDto>.Fail(403, "That role is not ticked for you.");
                wanted = match;
                target = Parse(wanted);
                if (target == null) return TesterResult<TesterMeDto>.Fail(400, "That role is not valid.");
            }

            if (string.Equals(row.CurrentKey, wanted, StringComparison.OrdinalIgnoreCase))
                return TesterResult<TesterMeDto>.Ok(await MeAsync(userId), "You are already acting as that role.");

            var userName = await _db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.UserName).FirstOrDefaultAsync();

            // 1. leave the place taken now (the previous holder gets it back)
            var left = await ReturnToOwnAsync(userId, userName);
            if (!left.Success) return TesterResult<TesterMeDto>.Fail(left.Status, left.Message);
            if (wantsOwn) return TesterResult<TesterMeDto>.Ok(await MeAsync(userId), "You are back to your own role.");

            // 2. take the new place; if that fails halfway, put everything back
            var (applied, saved) = await ApplyAsync(target!, userId);
            if (!applied.Success)
            {
                if (saved != null)
                {
                    var undone = await UndoAsync(saved, userId);
                    if (!undone.Success) _logger.LogWarning("Could not put the structure back after a failed switch for {User}: {Message}", userName, undone.Message);
                }
                return TesterResult<TesterMeDto>.Fail(applied.Status == 0 ? 400 : applied.Status, applied.Message);
            }

            await SaveStateAsync(userId, wanted, saved, userName);
            return TesterResult<TesterMeDto>.Ok(await MeAsync(userId), "You are now acting as that role. Your session needs a refresh to pick it up.");
        }

        private async Task<(AdminResult Result, Saved? Saved)> ApplyAsync(Target t, Guid testerId)
        {
            switch (t.Kind)
            {
                case Kind.Case:
                {
                    var r = await _org.AddMemberAsync(t.Id, testerId, null, testerId);
                    return (r, r.Success ? new Saved { Kind = "case", UnitId = t.Id } : null);
                }
                case Kind.Head:
                {
                    var unit = await _db.Units.AsNoTracking().Where(u => u.Id == t.Id)
                        .Select(u => new { u.Id, u.Name, u.DepartmentId, u.HeadUserId }).FirstOrDefaultAsync();
                    if (unit == null) return (AdminResult.NotFound("That unit no longer exists."), null);
                    var block = await BlockedAsync(unit.HeadUserId, testerId, "head of " + unit.Name);
                    if (block != null) return (AdminResult.Invalid(block), null);
                    var r = await _org.SetUnitHeadAsync(unit.Id, testerId, testerId);
                    return (r, r.Success ? new Saved { Kind = "head", UnitId = unit.Id, DepartmentId = unit.DepartmentId, PreviousHeadId = unit.HeadUserId } : null);
                }
                case Kind.Hod:
                {
                    var dept = await _db.Departments.AsNoTracking().Where(d => d.Id == t.Id).Select(d => new { d.Id, d.Name, d.HodUserId }).FirstOrDefaultAsync();
                    if (dept == null) return (AdminResult.NotFound("That department no longer exists."), null);
                    var block = await BlockedAsync(dept.HodUserId, testerId, "Head of Department of " + dept.Name);
                    if (block != null) return (AdminResult.Invalid(block), null);
                    var r = await _org.SetHodAsync(dept.Id, testerId, testerId);
                    return (r, r.Success ? new Saved { Kind = "hod", DepartmentId = dept.Id, PreviousHodId = dept.HodUserId } : null);
                }
                case Kind.Admin:
                {
                    var unit = await _db.Units.AsNoTracking().Where(u => u.Id == t.Id)
                        .Select(u => new { u.Id, u.Name, u.DepartmentId, u.HeadUserId, DepartmentName = u.Department!.Name, AdminUserId = u.Department.AdminUserId })
                        .FirstOrDefaultAsync();
                    if (unit == null) return (AdminResult.NotFound("That unit no longer exists."), null);
                    var blockAdmin = await BlockedAsync(unit.AdminUserId, testerId, "Department Admin of " + unit.DepartmentName);
                    if (blockAdmin != null) return (AdminResult.Invalid(blockAdmin), null);
                    var blockHead = await BlockedAsync(unit.HeadUserId, testerId, "head of " + unit.Name);
                    if (blockHead != null) return (AdminResult.Invalid(blockHead), null);

                    var saved = new Saved
                    {
                        Kind = "admin", UnitId = unit.Id, DepartmentId = unit.DepartmentId,
                        PreviousHeadId = unit.HeadUserId, PreviousAdminId = unit.AdminUserId
                    };
                    // The unit's head cannot change while that head is the Department Admin, so clear the admin first
                    if (unit.AdminUserId.HasValue)
                    {
                        var cleared = await _org.SetAdminAsync(unit.DepartmentId, null, testerId);
                        if (!cleared.Success) return (cleared, null);
                    }
                    var head = await _org.SetUnitHeadAsync(unit.Id, testerId, testerId);
                    if (!head.Success) return (head, saved);
                    var admin = await _org.SetAdminAsync(unit.DepartmentId, testerId, testerId);
                    return (admin, saved);
                }
                default:
                    return (AdminResult.Invalid("That role is not valid."), null);
            }
        }

        /// <summary>Hands the place back to whoever held it and removes the tester from the unit. Each step checks the real state first.</summary>
        private async Task<AdminResult> UndoAsync(Saved s, Guid testerId)
        {
            if (s.Kind == "case")
                return await LeaveUnitAsync(s.UnitId!.Value, testerId);

            if (s.Kind == "head")
            {
                var released = await ReleaseHeadAsync(s.UnitId!.Value, s.PreviousHeadId, testerId);
                if (!released.Success) return released;
                return await LeaveUnitAsync(s.UnitId.Value, testerId);
            }

            if (s.Kind == "hod")
            {
                var hod = await _db.Departments.AsNoTracking().Where(d => d.Id == s.DepartmentId!.Value).Select(d => d.HodUserId).FirstOrDefaultAsync();
                if (hod != testerId) return AdminResult.Ok("Not the Head of Department.");
                var restore = await StillValidAsync(s.PreviousHodId);
                var result = await _org.SetHodAsync(s.DepartmentId!.Value, restore, testerId);
                if (!result.Success && restore.HasValue) result = await _org.SetHodAsync(s.DepartmentId.Value, null, testerId);
                return result;
            }

            if (s.Kind == "admin")
            {
                var departmentId = s.DepartmentId!.Value;
                var admin = await _db.Departments.AsNoTracking().Where(d => d.Id == departmentId).Select(d => d.AdminUserId).FirstOrDefaultAsync();
                if (admin == testerId)
                {
                    var cleared = await _org.SetAdminAsync(departmentId, null, testerId);
                    if (!cleared.Success) return cleared;
                }
                var released = await ReleaseHeadAsync(s.UnitId!.Value, s.PreviousHeadId, testerId);
                if (!released.Success) return released;
                var left = await LeaveUnitAsync(s.UnitId.Value, testerId);
                if (!left.Success) return left;
                if (s.PreviousAdminId.HasValue)
                {
                    var now = await _db.Departments.AsNoTracking().Where(d => d.Id == departmentId).Select(d => d.AdminUserId).FirstOrDefaultAsync();
                    var previous = await StillValidAsync(s.PreviousAdminId);
                    if (!now.HasValue && previous.HasValue)
                    {
                        var back = await _org.SetAdminAsync(departmentId, previous, testerId);
                        if (!back.Success) _logger.LogWarning("The earlier Department Admin could not be put back: {Message}", back.Message);
                    }
                }
                return AdminResult.Ok("Done.");
            }

            return AdminResult.Ok("Nothing to undo.");
        }

        private async Task<AdminResult> LeaveUnitAsync(Guid unitId, Guid testerId)
        {
            var member = await _db.UnitMembers.AsNoTracking().AnyAsync(m => m.UnitId == unitId && m.UserId == testerId && m.IsActive);
            return member ? await _org.RemoveMemberAsync(unitId, testerId, testerId) : AdminResult.Ok("Not a member.");
        }

        private async Task<AdminResult> ReleaseHeadAsync(Guid unitId, Guid? previousHeadId, Guid testerId)
        {
            var head = await _db.Units.AsNoTracking().Where(u => u.Id == unitId).Select(u => u.HeadUserId).FirstOrDefaultAsync();
            if (head != testerId) return AdminResult.Ok("Not the head.");
            var restore = await StillValidAsync(previousHeadId);
            var result = await _org.SetUnitHeadAsync(unitId, restore, testerId);
            // If the earlier head cannot take it back, leave the unit with no head rather than leave the tester in charge
            if (!result.Success && restore.HasValue) result = await _org.SetUnitHeadAsync(unitId, null, testerId);
            return result;
        }

        private async Task<Guid?> StillValidAsync(Guid? userId)
        {
            if (!userId.HasValue) return null;
            var ok = await _db.Users.AsNoTracking().AnyAsync(u => u.Id == userId.Value && u.IsActive);
            return ok ? userId : null;
        }

        private async Task<TesterResult<string>> ReturnToOwnAsync(Guid userId, string? userName)
        {
            var row = await _db.TesterAccesses.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == userId);
            if (row == null || string.Equals(row.CurrentKey, Own, StringComparison.OrdinalIgnoreCase))
                return TesterResult<string>.Ok(string.Empty, "Already in their own place.");
            var saved = string.IsNullOrWhiteSpace(row.SavedJson) ? null : JsonSerializer.Deserialize<Saved>(row.SavedJson);
            if (saved != null)
            {
                var undone = await UndoAsync(saved, userId);
                if (!undone.Success) return TesterResult<string>.Fail(undone.Status == 0 ? 400 : undone.Status, undone.Message);
            }
            await SaveStateAsync(userId, Own, null, userName);
            return TesterResult<string>.Ok(string.Empty, "Back in their own place.");
        }

        private async Task SaveStateAsync(Guid userId, string key, Saved? saved, string? userName)
        {
            var row = await _db.TesterAccesses.FirstAsync(t => t.UserId == userId);
            var before = row.CurrentKey;
            row.CurrentKey = key;
            row.SavedJson = saved == null ? null : JsonSerializer.Serialize(saved);
            row.UpdatedAt = DateTime.UtcNow;
            if (!string.Equals(before, key, StringComparison.OrdinalIgnoreCase)) StageAudit(row, userName, "acting as " + before, "acting as " + key);
            await _db.SaveChangesAsync();
        }

        // ---------------- safety checks and helpers ----------------

        /// <summary>A tester may take a place that is empty, theirs, held by a test account or by another tester. Real staff are not displaced.</summary>
        private async Task<string?> BlockedAsync(Guid? holderId, Guid testerId, string slot)
        {
            if (!holderId.HasValue || holderId.Value == testerId || _gate.AllowDisplaceRealStaff) return null;
            var holder = await _db.Users.AsNoTracking().Where(u => u.Id == holderId.Value).Select(u => new { u.UserName, u.FullName }).FirstOrDefaultAsync();
            if (holder == null) return null;
            if (TestAccountSeeder.IsTestUserName(holder.UserName ?? string.Empty)) return null;
            if (await _db.TesterAccesses.AsNoTracking().AnyAsync(t => t.UserId == holderId.Value && t.IsEnabled)) return null;
            return DisplayName(holder.FullName, holder.UserName) + " is the " + slot
                + ". A tester can only take a place that is empty or held by a test account, so real staff are not disturbed.";
        }

        private async Task<bool> IsSuperAdminAsync(Guid userId) =>
            await _db.UserRoleAssignments.AsNoTracking().AnyAsync(a => a.UserId == userId && a.IsActive && a.RoleId == AppRoles.SuperAdminId);

        /// <summary>What the person already does in the structure, in words, or null when they work in no unit.</summary>
        private async Task<string?> StructureHeldAsync(Guid userId)
        {
            var member = await _db.UnitMembers.AsNoTracking().Where(m => m.UserId == userId && m.IsActive).Select(m => m.Unit!.Name).FirstOrDefaultAsync();
            if (member != null) return "a member of " + member;
            var head = await _db.Units.AsNoTracking().Where(u => u.HeadUserId == userId).Select(u => u.Name).FirstOrDefaultAsync();
            if (head != null) return "the head of " + head;
            var hod = await _db.Departments.AsNoTracking().Where(d => d.HodUserId == userId).Select(d => d.Name).FirstOrDefaultAsync();
            if (hod != null) return "the Head of Department of " + hod;
            var admin = await _db.Departments.AsNoTracking().Where(d => d.AdminUserId == userId).Select(d => d.Name).FirstOrDefaultAsync();
            if (admin != null) return "the Department Admin of " + admin;
            return null;
        }

        private void StageAudit(TesterAccess row, string? userName, string before, string after)
        {
            var actor = AuditActor.From(_http.HttpContext);
            _audit.Stage(actor.UserId, actor.DisplayName, AuditAction.RoleChanged, "TesterAccess", row.Id, userName,
                JsonSerializer.Serialize(new { tester = before }), JsonSerializer.Serialize(new { tester = after }),
                actor.IpAddress, actor.UserAgent, AuditModule.Units);
        }

        private static string DisplayName(string? fullName, string? userName) =>
            !string.IsNullOrWhiteSpace(fullName) ? fullName : (userName ?? "This person");
    }
}