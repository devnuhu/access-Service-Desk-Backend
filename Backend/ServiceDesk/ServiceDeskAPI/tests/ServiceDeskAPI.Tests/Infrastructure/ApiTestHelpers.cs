using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace ServiceDeskAPI.Tests.Infrastructure
{
    /// <summary>Small helpers shared by the API tests.</summary>
    public static class ApiTestHelpers
    {
        public sealed record SignIn(Guid UserId, string AccessToken, string RefreshToken, string CsrfToken, IReadOnlyList<string> SetCookies);

        public static HttpClient Client(ServiceDeskApiFactory factory) =>
            factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

        public static async Task<SignIn> SignInAsync(ServiceDeskApiFactory factory, string userName)
        {
            var response = await Client(factory).PostAsJsonAsync("/api/auth/login", new { username = userName, password = ServiceDeskApiFactory.TestPassword });
            response.EnsureSuccessStatusCode();
            var data = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data");
            var setCookies = response.Headers.TryGetValues("Set-Cookie", out var c) ? c.ToList() : new List<string>();
            return new SignIn(
                data.GetProperty("user").GetProperty("id").GetGuid(),
                FirstCookie(setCookies, "__Host-sd-accessToken", "__Secure-sd-accessToken"),
                FirstCookie(setCookies, "__Host-sd-refreshToken", "__Secure-sd-refreshToken"),
                data.GetProperty("csrfToken").GetString()!,
                setCookies);
        }

        /// <summary>The value of the first of these cookies that was set (the name depends on http or https).</summary>
        public static string FirstCookie(IEnumerable<string> setCookies, params string[] names)
        {
            var list = setCookies.ToList();
            var name = names.First(n => list.Any(l => l.StartsWith(n + "=", StringComparison.Ordinal)));
            return CookieValue(list, name);
        }

        /// <summary>POST with the refresh token in its cookie only (what a browser does). A null token sends no cookie.</summary>
        public static async Task<HttpResponseMessage> PostWithRefreshCookieAsync(ServiceDeskApiFactory factory, string path, string? refreshToken)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, path);
            if (refreshToken != null) request.Headers.Add("Cookie", "__Secure-sd-refreshToken=" + Uri.EscapeDataString(refreshToken));
            return await Client(factory).SendAsync(request);
        }

        public static Task<HttpResponseMessage> RefreshAsync(ServiceDeskApiFactory factory, string? refreshToken) =>
            PostWithRefreshCookieAsync(factory, "/api/auth/refresh", refreshToken);

        /// <summary>The value of one cookie from Set-Cookie lines.</summary>
        public static string CookieValue(IEnumerable<string> setCookies, string name)
        {
            var line = setCookies.First(c => c.StartsWith(name + "=", StringComparison.Ordinal));
            var value = line.Substring(name.Length + 1);
            var end = value.IndexOf(';');
            return Uri.UnescapeDataString(end >= 0 ? value.Substring(0, end) : value);
        }
    }
}