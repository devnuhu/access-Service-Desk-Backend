using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Application.Interfaces;
using ServiceDeskAPI.Domain;
using ServiceDeskAPI.Domain.Entities;
using ServiceDeskAPI.Infrastructure.Identity;
using ServiceDeskAPI.Infrastructure.Persistence;
using ServiceDeskAPI.Infrastructure.Testers;
using ServiceDeskAPI.Tests.Infrastructure;
using Xunit;

namespace ServiceDeskAPI.Tests.Testers
{
    /// <summary>The staging tester role switcher: acting as a case worker, head, Head of Department or Department Admin, and handing everything back.</summary>
    public class TesterSwitchTests : IClassFixture<ServiceDeskApiFactory>
    {
        private readonly ServiceDeskApiFactory _factory;

        public TesterSwitchTests(ServiceDeskApiFactory factory) => _factory = factory;

        private sealed class Lab : IDisposable
        {
            public IServiceScope Scope = null!;
            public AppDbContext Db = null!;
            public IOrganisationService Org = null!;
            public UserManager<User> Users = null!;
            public TesterAccessService Service = null!;
            public Guid DepartmentId;
            public Guid Unit1Id;
            public Guid Unit2Id;
            public void Dispose() => Scope.Dispose();
        }

        private async Task<Lab> NewLabAsync(bool gateOn = true)
        {
            var lab = new Lab { Scope = _factory.Services.CreateScope() };
            var sp = lab.Scope.ServiceProvider;
            lab.Db = sp.GetRequiredService<AppDbContext>();
            lab.Org = sp.GetRequiredService<IOrganisationService>();
            lab.Users = sp.GetRequiredService<UserManager<User>>();
            lab.Service = new TesterAccessService(lab.Db, lab.Org, sp.GetRequiredService<IAuditService>(), sp.GetRequiredService<IHttpContextAccessor>(),
                new TesterAccessGate(gateOn, false), NullLogger<TesterAccessService>.Instance);

            var tag = Guid.NewGuid().ToString("N").Substring(0, 5).ToUpperInvariant();
            var (department, dept) = await lab.Org.CreateDepartmentAsync(new CreateDepartmentRequest { Code = "T" + tag, Name = "Tester lab " + tag }, null);
            Assert.True(department.Success, department.Message);
            var (one, unit1) = await lab.Org.CreateUnitAsync(dept!.Id, new CreateUnitRequest { Code = "U1", Name = "Lab unit one " + tag }, null);
            Assert.True(one.Success, one.Message);
            var (two, unit2) = await lab.Org.CreateUnitAsync(dept.Id, new CreateUnitRequest { Code = "U2", Name = "Lab unit two " + tag }, null);
            Assert.True(two.Success, two.Message);
            lab.DepartmentId = dept.Id;
            lab.Unit1Id = unit1!.Id;
            lab.Unit2Id = unit2!.Id;
            return lab;
        }

        private static async Task<(Guid Id, string Name)> NewUserAsync(Lab lab, string prefix)
        {
            var name = prefix + Guid.NewGuid().ToString("N").Substring(0, 8);
            var user = new User { Id = Guid.NewGuid(), UserName = name, FullName = "Person " + name, IsActive = true, EmailConfirmed = true };
            var created = await lab.Users.CreateAsync(user, ServiceDeskApiFactory.TestPassword);
            Assert.True(created.Succeeded, string.Join("; ", created.Errors.Select(e => e.Description)));
            await RoleAssignments.EnsureDefaultRoleAsync(lab.Db, user.Id);
            return (user.Id, name);
        }

        private static string Case(Guid unitId) => "case:" + unitId.ToString("D");
        private static string Head(Guid unitId) => "head:" + unitId.ToString("D");
        private static string Hod(Guid departmentId) => "hod:" + departmentId.ToString("D");
        private static string Admin(Guid unitId) => "admin:" + unitId.ToString("D");

        private static Task<List<string>> RolesAsync(Lab lab, Guid userId) => RoleAssignments.GetActiveRoleNamesAsync(lab.Db, userId);

        private static Task<Guid?> HeadOfAsync(Lab lab, Guid unitId) =>
            lab.Db.Units.AsNoTracking().Where(u => u.Id == unitId).Select(u => u.HeadUserId).FirstOrDefaultAsync();

        private static Task<Guid?> HodOfAsync(Lab lab) =>
            lab.Db.Departments.AsNoTracking().Where(d => d.Id == lab.DepartmentId).Select(d => d.HodUserId).FirstOrDefaultAsync();

        private static Task<Guid?> AdminOfAsync(Lab lab) =>
            lab.Db.Departments.AsNoTracking().Where(d => d.Id == lab.DepartmentId).Select(d => d.AdminUserId).FirstOrDefaultAsync();

        private static async Task<bool> IsMemberAsync(Lab lab, Guid unitId, Guid userId) =>
            await lab.Db.UnitMembers.AsNoTracking().AnyAsync(m => m.UnitId == unitId && m.UserId == userId && m.IsActive);

        private static async Task SetUpAsync(Lab lab, Guid testerId, params string[] keys)
        {
            var saved = await lab.Service.SaveAsync(new SaveTesterRequest { UserId = testerId, Keys = keys.ToList() }, testerId);
            Assert.True(saved.Success, saved.Message);
        }

        [Fact]
        public async Task A_tester_acts_as_a_case_worker_and_goes_back_to_their_own_role()
        {
            using var lab = await NewLabAsync();
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Case(lab.Unit1Id));

            var switched = await lab.Service.SwitchAsync(tester.Id, Case(lab.Unit1Id));
            Assert.True(switched.Success, switched.Message);
            Assert.Contains(AppRoles.CaseWorker, await RolesAsync(lab, tester.Id));
            Assert.True(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
            Assert.Equal(Case(lab.Unit1Id), switched.Data!.CurrentKey);

            var back = await lab.Service.SwitchAsync(tester.Id, "own");
            Assert.True(back.Success, back.Message);
            Assert.DoesNotContain(AppRoles.CaseWorker, await RolesAsync(lab, tester.Id));
            Assert.False(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
        }

        [Fact]
        public async Task A_tester_takes_a_unit_head_place_from_a_test_account_and_hands_it_back()
        {
            using var lab = await NewLabAsync();
            var earlier = await NewUserAsync(lab, "test.hd");
            Assert.True((await lab.Org.SetUnitHeadAsync(lab.Unit1Id, earlier.Id, null)).Success);
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Head(lab.Unit1Id));

            var switched = await lab.Service.SwitchAsync(tester.Id, Head(lab.Unit1Id));
            Assert.True(switched.Success, switched.Message);
            Assert.Equal(tester.Id, await HeadOfAsync(lab, lab.Unit1Id));
            Assert.Contains(AppRoles.HeadOfUnit, await RolesAsync(lab, tester.Id));
            Assert.DoesNotContain(AppRoles.HeadOfUnit, await RolesAsync(lab, earlier.Id));

            var back = await lab.Service.SwitchAsync(tester.Id, "own");
            Assert.True(back.Success, back.Message);
            Assert.Equal(earlier.Id, await HeadOfAsync(lab, lab.Unit1Id));
            Assert.Contains(AppRoles.HeadOfUnit, await RolesAsync(lab, earlier.Id));
            Assert.DoesNotContain(AppRoles.HeadOfUnit, await RolesAsync(lab, tester.Id));
            Assert.False(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
        }

        [Fact]
        public async Task A_tester_takes_the_head_of_department_place_and_hands_it_back()
        {
            using var lab = await NewLabAsync();
            var earlier = await NewUserAsync(lab, "test.hod");
            Assert.True((await lab.Org.SetHodAsync(lab.DepartmentId, earlier.Id, null)).Success);
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Hod(lab.DepartmentId));

            var switched = await lab.Service.SwitchAsync(tester.Id, Hod(lab.DepartmentId));
            Assert.True(switched.Success, switched.Message);
            Assert.Equal(tester.Id, await HodOfAsync(lab));
            Assert.Contains(AppRoles.HOD, await RolesAsync(lab, tester.Id));

            var back = await lab.Service.SwitchAsync(tester.Id, "own");
            Assert.True(back.Success, back.Message);
            Assert.Equal(earlier.Id, await HodOfAsync(lab));
            Assert.DoesNotContain(AppRoles.HOD, await RolesAsync(lab, tester.Id));
        }

        [Fact]
        public async Task A_tester_acts_as_the_department_admin_and_the_earlier_admin_and_head_are_restored()
        {
            using var lab = await NewLabAsync();
            var earlier = await NewUserAsync(lab, "test.da");
            Assert.True((await lab.Org.SetUnitHeadAsync(lab.Unit1Id, earlier.Id, null)).Success);
            Assert.True((await lab.Org.SetAdminAsync(lab.DepartmentId, earlier.Id, null)).Success);
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Admin(lab.Unit1Id));

            var switched = await lab.Service.SwitchAsync(tester.Id, Admin(lab.Unit1Id));
            Assert.True(switched.Success, switched.Message);
            Assert.Equal(tester.Id, await AdminOfAsync(lab));
            Assert.Equal(tester.Id, await HeadOfAsync(lab, lab.Unit1Id));
            var roles = await RolesAsync(lab, tester.Id);
            Assert.Contains(AppRoles.DepartmentAdmin, roles);
            Assert.Contains(AppRoles.HeadOfUnit, roles);

            var back = await lab.Service.SwitchAsync(tester.Id, "own");
            Assert.True(back.Success, back.Message);
            Assert.Equal(earlier.Id, await AdminOfAsync(lab));
            Assert.Equal(earlier.Id, await HeadOfAsync(lab, lab.Unit1Id));
            Assert.False(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
            var after = await RolesAsync(lab, tester.Id);
            Assert.DoesNotContain(AppRoles.DepartmentAdmin, after);
            Assert.DoesNotContain(AppRoles.HeadOfUnit, after);
        }

        [Fact]
        public async Task A_tester_can_move_from_one_role_to_another_in_one_step()
        {
            using var lab = await NewLabAsync();
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Case(lab.Unit1Id), Head(lab.Unit2Id));

            Assert.True((await lab.Service.SwitchAsync(tester.Id, Case(lab.Unit1Id))).Success);
            var moved = await lab.Service.SwitchAsync(tester.Id, Head(lab.Unit2Id));
            Assert.True(moved.Success, moved.Message);
            Assert.False(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
            Assert.Equal(tester.Id, await HeadOfAsync(lab, lab.Unit2Id));
            Assert.Equal(Head(lab.Unit2Id), moved.Data!.CurrentKey);
        }

        [Fact]
        public async Task A_place_held_by_real_staff_is_not_taken_and_nothing_changes()
        {
            using var lab = await NewLabAsync();
            var real = await NewUserAsync(lab, "staff");
            Assert.True((await lab.Org.SetUnitHeadAsync(lab.Unit1Id, real.Id, null)).Success);
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Head(lab.Unit1Id));

            var refused = await lab.Service.SwitchAsync(tester.Id, Head(lab.Unit1Id));
            Assert.False(refused.Success);
            Assert.Contains("Person " + real.Name, refused.Message);
            Assert.Equal(real.Id, await HeadOfAsync(lab, lab.Unit1Id));
            Assert.DoesNotContain(AppRoles.HeadOfUnit, await RolesAsync(lab, tester.Id));

            var me = await lab.Service.MeAsync(tester.Id);
            Assert.NotNull(me.Choices.Single(c => c.Key == Head(lab.Unit1Id)).BlockedReason);
        }

        [Fact]
        public async Task A_role_that_was_not_ticked_cannot_be_taken()
        {
            using var lab = await NewLabAsync();
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Case(lab.Unit1Id));

            var refused = await lab.Service.SwitchAsync(tester.Id, Head(lab.Unit1Id));
            Assert.False(refused.Success);
            Assert.Equal(403, refused.Status);
        }

        [Fact]
        public async Task Someone_who_is_not_a_tester_cannot_switch()
        {
            using var lab = await NewLabAsync();
            var person = await NewUserAsync(lab, "test.nt");
            var refused = await lab.Service.SwitchAsync(person.Id, Case(lab.Unit1Id));
            Assert.False(refused.Success);
            Assert.Equal(403, refused.Status);
            Assert.False((await lab.Service.MeAsync(person.Id)).IsTester);
        }

        [Fact]
        public async Task A_super_admin_and_someone_already_in_a_unit_cannot_be_set_up()
        {
            using var lab = await NewLabAsync();
            var boss = await NewUserAsync(lab, "test.sa");
            await RoleAssignments.EnsureRoleAsync(lab.Db, boss.Id, AppRoles.SuperAdmin, null);
            var refusedBoss = await lab.Service.SaveAsync(new SaveTesterRequest { UserId = boss.Id, Keys = new List<string> { Case(lab.Unit1Id) } }, boss.Id);
            Assert.False(refusedBoss.Success);

            var worker = await NewUserAsync(lab, "test.cw");
            Assert.True((await lab.Org.AddMemberAsync(lab.Unit2Id, worker.Id, null, null)).Success);
            var refusedWorker = await lab.Service.SaveAsync(new SaveTesterRequest { UserId = worker.Id, Keys = new List<string> { Case(lab.Unit1Id) } }, worker.Id);
            Assert.False(refusedWorker.Success);
            Assert.Equal(400, refusedWorker.Status);

            var empty = await NewUserAsync(lab, "test.em");
            var none = await lab.Service.SaveAsync(new SaveTesterRequest { UserId = empty.Id, Keys = new List<string>() }, empty.Id);
            Assert.False(none.Success);
        }

        [Fact]
        public async Task Removing_a_tester_hands_everything_back()
        {
            using var lab = await NewLabAsync();
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Case(lab.Unit1Id));
            Assert.True((await lab.Service.SwitchAsync(tester.Id, Case(lab.Unit1Id))).Success);

            var removed = await lab.Service.DisableAsync(tester.Id, tester.Id);
            Assert.True(removed.Success, removed.Message);
            Assert.False(await IsMemberAsync(lab, lab.Unit1Id, tester.Id));
            Assert.DoesNotContain(AppRoles.CaseWorker, await RolesAsync(lab, tester.Id));
            Assert.False((await lab.Service.MeAsync(tester.Id)).IsTester);
            Assert.DoesNotContain(await lab.Service.ListAsync(), t => t.UserId == tester.Id);
        }

        [Fact]
        public async Task The_choices_list_has_the_own_role_first_then_the_ticked_ones()
        {
            using var lab = await NewLabAsync();
            var tester = await NewUserAsync(lab, "test.tsw");
            await SetUpAsync(lab, tester.Id, Case(lab.Unit1Id), Hod(lab.DepartmentId));

            var me = await lab.Service.MeAsync(tester.Id);
            Assert.True(me.Available);
            Assert.True(me.IsTester);
            Assert.Equal("own", me.CurrentKey);
            Assert.Equal(3, me.Choices.Count);
            Assert.Equal("own", me.Choices[0].Key);
            Assert.True(me.Choices[0].Current);
        }

        [Fact]
        public async Task When_the_switch_is_off_nothing_can_be_set_up_or_switched()
        {
            using var lab = await NewLabAsync(gateOn: false);
            var person = await NewUserAsync(lab, "test.off");
            var saved = await lab.Service.SaveAsync(new SaveTesterRequest { UserId = person.Id, Keys = new List<string> { Case(lab.Unit1Id) } }, person.Id);
            Assert.False(saved.Success);
            Assert.Equal(409, saved.Status);
            var switched = await lab.Service.SwitchAsync(person.Id, Case(lab.Unit1Id));
            Assert.False(switched.Success);
            Assert.False((await lab.Service.MeAsync(person.Id)).Available);
        }

        [Fact]
        public void The_gate_is_off_in_Production_and_when_not_switched_on()
        {
            Assert.False(new TesterAccessGate(false, true).Enabled);
            Assert.False(new TesterAccessGate(false, true).AllowDisplaceRealStaff);
            Assert.True(new TesterAccessGate(true, false).Enabled);
            Assert.False(new TesterAccessGate(true, false).AllowDisplaceRealStaff);
        }
    }
}