using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Domain.Entities;
using ServiceDeskAPI.Domain.Enums;
using ServiceDeskAPI.Domain.Tickets;
using ServiceDeskAPI.Infrastructure.Identity;
using ServiceDeskAPI.Infrastructure.Persistence;
using ServiceDeskAPI.Tests.Infrastructure;
using Xunit;

namespace ServiceDeskAPI.Tests.Catalogue
{
    /// <summary>A ticket's priority comes from its category: the head of the unit (or a Super Admin) sets it, nobody else.</summary>
    public class CategoryPriorityTests : IClassFixture<ServiceDeskApiFactory>
    {
        private readonly ServiceDeskApiFactory _factory;

        public CategoryPriorityTests(ServiceDeskApiFactory factory) => _factory = factory;

        private sealed record Lab(Guid CategoryId, string HeadName, string WorkerName, string OtherHeadName);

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
            var name = "test.cp" + Guid.NewGuid().ToString("N").Substring(0, 8);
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

        private async Task<Lab> NewLabAsync()
        {
            var admin = await As("test.superadmin");
            var tag = Guid.NewGuid().ToString("N").Substring(0, 5).ToUpperInvariant();
            var department = await Ok<DepartmentDto>(await admin.PostAsJsonAsync("/api/admin/departments", new { code = "Q" + tag, name = "Priority lab " + tag }));
            var unit = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "U1", name = "Priority unit " + tag }));
            var otherUnit = await Ok<UnitDto>(await admin.PostAsJsonAsync($"/api/admin/departments/{department.Id}/units", new { code = "U2", name = "Other unit " + tag }));
            var head = await NewUserAsync();
            var otherHead = await NewUserAsync();
            var worker = await NewUserAsync();
            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{unit.Id}/head", new { userId = head.Id }));
            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/admin/units/{otherUnit.Id}/head", new { userId = otherHead.Id }));
            await Ok<MessageDto>(await admin.PostAsJsonAsync($"/api/admin/units/{unit.Id}/members", new { userId = worker.Id }));
            var category = await Ok<CategoryAdminDto>(await admin.PostAsJsonAsync("/api/admin/categories",
                new { unitId = unit.Id, name = "Priority category " + tag, timelineHours = 24, defaultPriority = 2 }));
            return new Lab(category.Id, head.Name, worker.Name, otherHead.Name);
        }

        private async Task<TicketPriority> CategoryPriorityAsync(Guid categoryId)
        {
            using var scope = _factory.Services.CreateScope();
            return (await scope.ServiceProvider.GetRequiredService<AppDbContext>().Categories.AsNoTracking().FirstAsync(c => c.Id == categoryId)).DefaultPriority;
        }

        private async Task<TicketPriority> RaiseAndReadPriorityAsync(Guid categoryId)
        {
            var form = new MultipartFormDataContent
            {
                { new StringContent(categoryId.ToString()), "categoryId" },
                { new StringContent(TicketSeed.HeadquartersLocationId.ToString()), "locationId" },
                { new StringContent("Priority from category " + Guid.NewGuid().ToString("N")), "subject" },
                { new StringContent("<p>Please help.</p>"), "descriptionHtml" }
            };
            var created = await Ok<CreatedTicketDto>(await (await As("test.requester")).PostAsync("/api/tickets", form));
            using var scope = _factory.Services.CreateScope();
            return (await scope.ServiceProvider.GetRequiredService<AppDbContext>().Tickets.AsNoTracking().FirstAsync(t => t.Id == created.Id)).Priority;
        }

        [Fact]
        public async Task The_head_of_the_unit_sets_the_category_priority_and_new_tickets_start_there()
        {
            var lab = await NewLabAsync();
            Assert.Equal(TicketPriority.Medium, await RaiseAndReadPriorityAsync(lab.CategoryId));

            var head = await As(lab.HeadName);
            await Ok<MessageDto>(await head.PutAsJsonAsync($"/api/categories/{lab.CategoryId}/priority", new { priority = 4 }));

            Assert.Equal(TicketPriority.Critical, await CategoryPriorityAsync(lab.CategoryId));
            Assert.Equal(TicketPriority.Critical, await RaiseAndReadPriorityAsync(lab.CategoryId));
        }

        [Fact]
        public async Task A_case_worker_another_unit_head_and_a_requester_cannot_set_it()
        {
            var lab = await NewLabAsync();
            foreach (var name in new[] { lab.WorkerName, lab.OtherHeadName, "test.requester" })
            {
                var response = await (await As(name)).PutAsJsonAsync($"/api/categories/{lab.CategoryId}/priority", new { priority = 4 });
                Assert.Equal(System.Net.HttpStatusCode.Forbidden, response.StatusCode);
            }
            Assert.Equal(TicketPriority.Medium, await CategoryPriorityAsync(lab.CategoryId));
        }

        [Fact]
        public async Task A_super_admin_can_set_it_and_a_bad_value_or_unknown_category_is_refused()
        {
            var lab = await NewLabAsync();
            var admin = await As("test.superadmin");

            await Ok<MessageDto>(await admin.PutAsJsonAsync($"/api/categories/{lab.CategoryId}/priority", new { priority = 1 }));
            Assert.Equal(TicketPriority.Low, await CategoryPriorityAsync(lab.CategoryId));

            Assert.Equal(System.Net.HttpStatusCode.BadRequest,
                (await admin.PutAsJsonAsync($"/api/categories/{lab.CategoryId}/priority", new { priority = 9 })).StatusCode);
            Assert.Equal(System.Net.HttpStatusCode.NotFound,
                (await admin.PutAsJsonAsync($"/api/categories/{Guid.NewGuid()}/priority", new { priority = 2 })).StatusCode);
            Assert.Equal(TicketPriority.Low, await CategoryPriorityAsync(lab.CategoryId));
        }
    }
}