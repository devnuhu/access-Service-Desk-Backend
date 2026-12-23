using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Domain;
using ServiceDeskAPI.Domain.Entities;
using ServiceDeskAPI.Infrastructure.Identity;
using ServiceDeskAPI.Infrastructure.Persistence;
using ServiceDeskAPI.Tests.Infrastructure;
using ServiceDeskAPI.Application.Interfaces;
using ServiceDeskAPI.Domain.Enums;
using ServiceDeskAPI.Domain.Tickets;
using Xunit;

namespace ServiceDeskAPI.Tests.Organisation
{
    /// <summary>Step 6b-1: the Department Admin (a unit head named by the Super Admin).</summary>
    public class IctDepartmentTests : IClassFixture<ServiceDeskApiFactory>
    {
        private readonly ServiceDeskApiFactory _factory;

        public IctDepartmentTests(ServiceDeskApiFactory factory) => _factory = factory;

        private async Task<HttpClient> As(string userName)
        {
            var signIn = await ApiTestHelpers.SignInAsync(_factory, userName);
            var client = ApiTestHelpers.Client(_factory);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", signIn.AccessToken);
            return client;
        }

        private async Task<(Guid Id, string Name)> NewUserAsync()
        {
            using var scope = _factory.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var name = "test.da" + Guid.NewGuid().ToString("N").Substring(0, 8);
            var user = new User { Id = Guid.NewGuid(), UserName = name, FullName = "Person " + name, IsActive = true, EmailConfirmed = true };
            var created = await users.CreateAsync(user, ServiceDeskApiFactory.TestPassword);
            Assert.True(created.Succeeded, string.Join("; ", created.Errors.Select(e => e.Description)));
            await RoleAssignments.EnsureDefaultRoleAsync(db, user.Id);
            return (user.Id, name);
        }

        private static async Task<T> Ok<T>(HttpResponseMessage response)
        {
            Assert.True(response.IsSuccessStatusCode, response.StatusCode + ": " + await response.Content.ReadAsStringAsync());
            return (await response.Content.ReadFromJsonAsync<T>())!;
        }

        private async Task<(Guid DepartmentId, Guid UnitId, Guid HeadId, string HeadName)> NewDepartmentAsync()
        {
            var admin = await As("test.superadmin");
            var tag = Guid.NewGuid().ToString("N").Substring(0, 5).ToUpperInvariant();
            var department = await Ok<DepartmentDto>(await admin.PostAsJsonAsync("/api/admin/departments", new { code = "A" + tag, name = "Admin lab " + tag }));
            var unit = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "U1", name = "Admin unit " + tag }));
            var head = await NewUserAsync();
            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{unit.Id}/head", new { userId = head.Id }));
            return (department.Id, unit.Id, head.Id, head.Name);
        }

        private async Task<bool> HoldsAdminRoleAsync(Guid userId)
        {
            using var scope = _factory.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<AppDbContext>().UserRoleAssignments
                .AnyAsync(a => a.UserId == userId && a.RoleId == AppRoles.DepartmentAdminId && a.IsActive);
        }

        // ---- the ICT work: a Department Admin who is an ordinary unit member ----

        private sealed record Lab(Guid Department, Guid UnitA, Guid UnitB, Guid CategoryA, Guid CategoryB, string Tag);

        private async Task<Lab> NewLabAsync()
        {
            var admin = await As("test.superadmin");
            var tag = Guid.NewGuid().ToString("N").Substring(0, 5).ToUpperInvariant();
            var department = await Ok<DepartmentDto>(await admin.PostAsJsonAsync("/api/admin/departments", new { code = "I" + tag, name = "Ict lab " + tag }));
            var unitA = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "UA", name = "Ict unit A " + tag }));
            var unitB = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "UB", name = "Ict unit B " + tag }));
            foreach (var unit in new[] { unitA, unitB })
            {
                var head = await NewUserAsync();
                await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{unit.Id}/head", new { userId = head.Id }));
            }
            var categoryA = await Ok<CategoryAdminDto>(await admin.PostAsJsonAsync("/api/admin/categories", new { unitId = unitA.Id, name = "Ict category A " + tag, timelineHours = 24, defaultPriority = 2 }));
            var categoryB = await Ok<CategoryAdminDto>(await admin.PostAsJsonAsync("/api/admin/categories", new { unitId = unitB.Id, name = "Ict category B " + tag, timelineHours = 24, defaultPriority = 2 }));
            return new Lab(department.Id, unitA.Id, unitB.Id, categoryA.Id, categoryB.Id, tag);
        }

        private async Task<(Guid Id, string Name)> AddMemberAsync(Guid unitId, Guid? mapCategory = null)
        {
            var admin = await As("test.superadmin");
            var person = await NewUserAsync();
            await Ok<MessageDto>(await admin.PostAsJsonAsync($"/api/admin/units/{unitId}/members", new { userId = person.Id }));
            if (mapCategory.HasValue)
                await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{unitId}/skills/{person.Id}", new { categoryIds = new[] { mapCategory.Value } }));
            return person;
        }

        private async Task SetDepartmentAdminAsync(Guid departmentId, Guid userId) =>
            await Ok<MessageDto>(await (await As("test.superadmin")).PutAsJsonAsync($"/api/admin/departments/{departmentId}/admin", new { userId }));

        private async Task<CreatedTicketDto> RaiseAsync(Guid categoryId)
        {
            var form = new MultipartFormDataContent
            {
                { new StringContent(categoryId.ToString()), "categoryId" },
                { new StringContent(TicketSeed.HeadquartersLocationId.ToString()), "locationId" },
                { new StringContent("Ict test"), "subject" },
                { new StringContent("<p>Please help.</p>"), "descriptionHtml" }
            };
            return await Ok<CreatedTicketDto>(await (await As("test.requester")).PostAsync("/api/tickets", form));
        }

        private async Task<Ticket> TicketAsync(Guid id)
        {
            using var scope = _factory.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Tickets.AsNoTracking().SingleAsync(t => t.Id == id);
        }

        [Fact]
        public async Task An_ordinary_unit_member_can_be_the_department_admin_and_stays_in_the_unit_while_they_are()
        {
            var lab = await NewLabAsync();
            var admin = await As("test.superadmin");
            var person = await AddMemberAsync(lab.UnitA);

            await SetDepartmentAdminAsync(lab.Department, person.Id);
            Assert.True(await HoldsAdminRoleAsync(person.Id));

            var refused = await admin.DeleteAsync($"/api/admin/units/{lab.UnitA}/members/{person.Id}");
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);

            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/departments/{lab.Department}/admin", new { userId = (Guid?)null }));
            await Ok<MessageDto>(await admin.DeleteAsync($"/api/admin/units/{lab.UnitA}/members/{person.Id}"));
        }

        [Fact]
        public async Task A_department_admin_who_is_a_member_and_handles_the_category_gets_tickets_like_the_others()
        {
            var lab = await NewLabAsync();
            var person = await AddMemberAsync(lab.UnitA, lab.CategoryA);
            await SetDepartmentAdminAsync(lab.Department, person.Id);

            var ticket = await RaiseAsync(lab.CategoryA);

            Assert.Equal(person.Id, (await TicketAsync(ticket.Id)).AssigneeUserId);
        }

        [Fact]
        public async Task The_department_admin_cancels_any_unfinished_ticket_of_the_department_and_a_plain_member_cannot()
        {
            var lab = await NewLabAsync();
            var worker = await AddMemberAsync(lab.UnitA, lab.CategoryA);
            var deptAdmin = await AddMemberAsync(lab.UnitA);
            var bystander = await AddMemberAsync(lab.UnitA);
            await SetDepartmentAdminAsync(lab.Department, deptAdmin.Id);

            var assigned = await RaiseAsync(lab.CategoryA);
            Assert.Equal(worker.Id, (await TicketAsync(assigned.Id)).AssigneeUserId);

            var refused = await (await As(bystander.Name)).PostAsJsonAsync($"/api/tickets/{assigned.Id}/cancel", new { reason = "Not mine to cancel" });
            Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);

            var adminClient = await As(deptAdmin.Name);
            var actions = await Ok<TicketActionsDto>(await adminClient.GetAsync($"/api/tickets/{assigned.Id}/actions"));
            Assert.True(actions.CanCancel);
            await Ok<MessageDto>(await adminClient.PostAsJsonAsync($"/api/tickets/{assigned.Id}/cancel", new { reason = "Raised in the wrong department" }));
            Assert.Equal(TicketStatus.Cancelled, (await TicketAsync(assigned.Id)).Status);

            var waiting = await RaiseAsync(lab.CategoryB);
            Assert.Equal(TicketStatus.New, (await TicketAsync(waiting.Id)).Status);
            await Ok<MessageDto>(await adminClient.PostAsJsonAsync($"/api/tickets/{waiting.Id}/cancel", new { reason = "Duplicate of another request" }));
            Assert.Equal(TicketStatus.Cancelled, (await TicketAsync(waiting.Id)).Status);
        }

        [Fact]
        public async Task The_department_admin_sees_the_pool_of_every_unit_and_can_assign_into_any_unit()
        {
            var lab = await NewLabAsync();
            var deptAdmin = await AddMemberAsync(lab.UnitA);
            var colleague = await AddMemberAsync(lab.UnitA);
            var unitBMember = await AddMemberAsync(lab.UnitB);
            await SetDepartmentAdminAsync(lab.Department, deptAdmin.Id);

            var waiting = await RaiseAsync(lab.CategoryB); // nobody handles it, so it stays New in the pool of unit B
            Assert.Equal(TicketStatus.New, (await TicketAsync(waiting.Id)).Status);

            var adminClient = await As(deptAdmin.Name);
            var adminPool = await Ok<PoolPageDto>(await adminClient.GetAsync("/api/pool?pageSize=100"));
            Assert.Contains(adminPool.Items, i => i.Reference == waiting.Reference);

            var colleaguePool = await Ok<PoolPageDto>(await (await As(colleague.Name)).GetAsync("/api/pool?pageSize=100"));
            Assert.DoesNotContain(colleaguePool.Items, i => i.Reference == waiting.Reference);

            var pick = await adminClient.PostAsync($"/api/tickets/{waiting.Id}/pick", null);
            Assert.Equal(HttpStatusCode.Forbidden, pick.StatusCode);

            await Ok<MessageDto>(await adminClient.PostAsJsonAsync($"/api/tickets/{waiting.Id}/reassign", new { toUserId = unitBMember.Id, reason = "Sent to the right unit" }));
            var moved = await TicketAsync(waiting.Id);
            Assert.Equal(unitBMember.Id, moved.AssigneeUserId);
            Assert.Equal(TicketStatus.Assigned, moved.Status);
        }

        [Fact]
        public async Task The_requests_by_status_report_counts_each_status_and_the_department_admin_runs_it_for_the_whole_department()
        {
            var lab = await NewLabAsync();
            await AddMemberAsync(lab.UnitA, lab.CategoryA);
            var deptAdmin = await AddMemberAsync(lab.UnitA);
            await SetDepartmentAdminAsync(lab.Department, deptAdmin.Id);
            await RaiseAsync(lab.CategoryA); // assigned: Open
            await RaiseAsync(lab.CategoryB); // nobody handles it: New

            var spec = new ReportSpec
            {
                DepartmentId = lab.Department, Preset = "all", GroupBy = "unit",
                Measures = new() { "statusNew", "statusOpen", "statusPending", "statusResolved", "count" }
            };
            using var scope = _factory.Services.CreateScope();
            var reports = scope.ServiceProvider.GetRequiredService<IReportService>();
            var (problem, result) = await reports.RunAsync(spec, deptAdmin.Id, false);

            Assert.Null(problem);
            Assert.Equal(2, result!.Rows.Count);
            var a = Assert.Single(result.Rows, r => (string?)r[0] == "Ict unit A " + lab.Tag);
            var b = Assert.Single(result.Rows, r => (string?)r[0] == "Ict unit B " + lab.Tag);
            Assert.Equal(new[] { 0, 1, 0, 0, 1 }, a.Skip(1).Select(v => Convert.ToInt32(v)).ToArray());
            Assert.Equal(new[] { 1, 0, 0, 0, 1 }, b.Skip(1).Select(v => Convert.ToInt32(v)).ToArray());
            Assert.NotNull(result.Totals);
            Assert.Equal(1, Convert.ToInt32(result.Totals![1]));
            Assert.Equal(1, Convert.ToInt32(result.Totals![2]));
            Assert.Equal(2, Convert.ToInt32(result.Totals![5]));
        }
    }
}