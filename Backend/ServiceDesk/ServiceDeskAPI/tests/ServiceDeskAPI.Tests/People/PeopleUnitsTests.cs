using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Domain.Entities;
using ServiceDeskAPI.Infrastructure.Identity;
using ServiceDeskAPI.Infrastructure.Persistence;
using ServiceDeskAPI.Tests.Infrastructure;
using Xunit;

namespace ServiceDeskAPI.Tests.People
{
    /// <summary>People and roles: each person shows the unit(s) they work in, whether they head it, and the categories they can take.</summary>
    public class PeopleUnitsTests : IClassFixture<ServiceDeskApiFactory>
    {
        private readonly ServiceDeskApiFactory _factory;

        public PeopleUnitsTests(ServiceDeskApiFactory factory) => _factory = factory;

        private async Task<HttpClient> As(string userName)
        {
            var signIn = await ApiTestHelpers.SignInAsync(_factory, userName);
            var client = ApiTestHelpers.Client(_factory);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", signIn.AccessToken);
            return client;
        }

        private static async Task<T> Ok<T>(HttpResponseMessage response)
        {
            Assert.True(response.IsSuccessStatusCode, response.StatusCode + ": " + await response.Content.ReadAsStringAsync());
            return (await response.Content.ReadFromJsonAsync<T>())!;
        }

        private async Task<(Guid Id, string Name)> NewUserAsync()
        {
            using var scope = _factory.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var name = "test.pu" + Guid.NewGuid().ToString("N").Substring(0, 8);
            var user = new User { Id = Guid.NewGuid(), UserName = name, FullName = "Person " + name, IsActive = true, EmailConfirmed = true };
            var created = await users.CreateAsync(user, ServiceDeskApiFactory.TestPassword);
            Assert.True(created.Succeeded, string.Join("; ", created.Errors.Select(e => e.Description)));
            await RoleAssignments.EnsureDefaultRoleAsync(db, user.Id);
            return (user.Id, name);
        }

        private async Task AddMemberAsync(Guid unitId, Guid userId, bool active)
        {
            using var scope = _factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.UnitMembers.Add(new UnitMember { Id = Guid.NewGuid(), UnitId = unitId, UserId = userId, IsActive = active });
            await db.SaveChangesAsync();
        }

        private async Task<(Guid UnitId, string UnitName, string DepartmentName, Guid HeadId, string Tag)> NewUnitWithHeadAsync()
        {
            var admin = await As("test.superadmin");
            var tag = Guid.NewGuid().ToString("N").Substring(0, 5).ToUpperInvariant();
            var departmentName = "People lab " + tag;
            var unitName = "People unit " + tag;
            var department = await Ok<DepartmentDto>(await admin.PostAsJsonAsync("/api/admin/departments", new { code = "P" + tag, name = departmentName }));
            var unit = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "U1", name = unitName }));
            var head = await NewUserAsync();
            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{unit.Id}/head", new { userId = head.Id }));
            return (unit.Id, unitName, departmentName, head.Id, tag);
        }

        private async Task<List<AdminUserDto>> ListAsync(string search)
        {
            var admin = await As("test.superadmin");
            var page = await Ok<PagedResult<AdminUserDto>>(await admin.GetAsync("/api/admin/users?pageSize=50&search=" + Uri.EscapeDataString(search)));
            return page.Items;
        }

        [Fact]
        public async Task A_unit_head_shows_the_unit_the_department_and_the_head_marker()
        {
            var lab = await NewUnitWithHeadAsync();
            var head = (await ListAsync("People unit " + lab.Tag)).Single(p => p.Id == lab.HeadId);

            var unit = Assert.Single(head.Units);
            Assert.Equal(lab.UnitId, unit.UnitId);
            Assert.Equal(lab.UnitName, unit.UnitName);
            Assert.Equal(lab.DepartmentName, unit.DepartmentName);
            Assert.True(unit.IsHead);
        }

        [Fact]
        public async Task A_case_worker_shows_the_unit_without_the_head_marker_and_zero_categories()
        {
            var lab = await NewUnitWithHeadAsync();
            var worker = await NewUserAsync();
            await AddMemberAsync(lab.UnitId, worker.Id, active: true);

            var person = (await ListAsync(worker.Name)).Single(p => p.Id == worker.Id);

            var unit = Assert.Single(person.Units);
            Assert.Equal(lab.UnitName, unit.UnitName);
            Assert.False(unit.IsHead);
            Assert.Equal(0, person.CategoryCount);
        }

        [Fact]
        public async Task Searching_a_unit_name_finds_its_members()
        {
            var lab = await NewUnitWithHeadAsync();
            var worker = await NewUserAsync();
            await AddMemberAsync(lab.UnitId, worker.Id, active: true);

            var found = (await ListAsync("People unit " + lab.Tag)).Select(p => p.Id).ToList();

            Assert.Contains(worker.Id, found);
            Assert.Contains(lab.HeadId, found);
        }

        [Fact]
        public async Task Someone_who_left_the_unit_or_never_joined_one_has_no_unit()
        {
            var lab = await NewUnitWithHeadAsync();
            var left = await NewUserAsync();
            await AddMemberAsync(lab.UnitId, left.Id, active: false);
            var never = await NewUserAsync();

            Assert.Empty((await ListAsync(left.Name)).Single(p => p.Id == left.Id).Units);
            Assert.Empty((await ListAsync(never.Name)).Single(p => p.Id == never.Id).Units);
        }
    }
}