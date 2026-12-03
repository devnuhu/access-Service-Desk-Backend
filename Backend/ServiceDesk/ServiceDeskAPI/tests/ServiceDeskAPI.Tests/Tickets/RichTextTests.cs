using ServiceDeskAPI.Infrastructure.Tickets;
using Xunit;

namespace ServiceDeskAPI.Tests.Tickets
{
    /// <summary>The rich-text cleaner: what the editor needs survives, anything that could run code does not.</summary>
    public class RichTextTests
    {
        [Fact]
        public void Formatting_lists_links_and_tables_survive()
        {
            var html = RichText.Clean(
                "<h2>Request</h2><p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s> <mark>hi</mark> <span style=\"color: #ff0000\">red</span></p>" +
                "<ul><li>one</li></ul><ol start=\"3\"><li>three</li></ol><p style=\"text-align: center\"><a href=\"https://www.accessarmpensions.com\">site</a></p>" +
                "<table><colgroup><col style=\"width: 120px\"></colgroup><tbody><tr><th colspan=\"2\">Head</th></tr><tr><td>A1</td><td>B1</td></tr></tbody></table>");

            Assert.Contains("<h2>Request</h2>", html);
            Assert.Contains("<strong>Bold</strong>", html);
            Assert.Contains("<mark>hi</mark>", html);
            Assert.Contains("color: rgba(255, 0, 0, 1)", html.Replace("#ff0000", "rgba(255, 0, 0, 1)"));
            Assert.Contains("<ol start=\"3\">", html);
            Assert.Contains("text-align: center", html);
            Assert.Contains("href=\"https://www.accessarmpensions.com\"", html);
            Assert.Contains("rel=\"noopener noreferrer nofollow\"", html);
            Assert.Contains("<th colspan=\"2\">Head</th>", html);
            Assert.Contains("<td>A1</td>", html);
        }

        [Fact]
        public void Scripts_handlers_images_and_dangerous_links_are_removed()
        {
            var html = RichText.Clean(
                "<p onclick=\"alert(1)\">Hi<script>alert(2)</script></p><img src=\"x\" onerror=\"alert(3)\">" +
                "<a href=\"javascript:alert(4)\">bad</a><a href=\"data:text/html;base64,PHNjcmlwdD4=\">data</a>" +
                "<iframe src=\"https://evil.example\"></iframe><form><input value=\"x\"></form>" +
                "<p style=\"position: fixed; background-image: url(https://evil.example/x.png); color: blue\">styled</p>");

            Assert.DoesNotContain("script", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("onclick", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("onerror", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("<img", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("javascript:", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("data:", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("iframe", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("<input", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("position", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("url(", html, StringComparison.OrdinalIgnoreCase);
            Assert.Contains("Hi", html);
            Assert.Contains("styled", html);
        }

        [Theory]
        [InlineData("<a href=\"JaVaScRiPt:alert(1)\">x</a>")]
        [InlineData("<a href=\"java&#x09;script:alert(1)\">x</a>")]
        [InlineData("<a href=\"&#106;avascript:alert(1)\">x</a>")]
        [InlineData("<a href=\"  javascript:alert(1)\">x</a>")]
        [InlineData("<a href=\"vbscript:msgbox(1)\">x</a>")]
        [InlineData("<svg onload=\"alert(1)\"><circle r=\"1\"></circle></svg>x")]
        [InlineData("<math><mi xlink:href=\"javascript:alert(1)\">x</mi></math>")]
        [InlineData("<p style=\"color: expression(alert(1))\">x</p>")]
        [InlineData("<p style=\"background-color: url(javascript:alert(1))\">x</p>")]
        [InlineData("<object data=\"https://evil.example/x.swf\"></object><embed src=\"https://evil.example/x\">x")]
        [InlineData("<base href=\"https://evil.example/\"><meta http-equiv=\"refresh\" content=\"0;url=https://evil.example\">x")]
        [InlineData("<style>p{color:red}</style><link rel=\"stylesheet\" href=\"https://evil.example/x.css\">x")]
        [InlineData("<scr<script>ipt>alert(1)</scr</script>ipt>x")]
        [InlineData("<p title=\"x\" onmouseover=\"alert(1)\" data-x=\"1\">x</p>")]
        public void Disguised_script_is_removed(string input)
        {
            var html = RichText.Clean(input);

            Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("javascript:", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("vbscript:", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("expression(", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("url(", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(" on", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("data-", html, StringComparison.OrdinalIgnoreCase);
            foreach (var tag in new[] { "<svg", "<math", "<object", "<embed", "<base", "<meta", "<style", "<link" })
                Assert.DoesNotContain(tag, html, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public void Plain_text_keeps_lines_and_table_cells()
        {
            var text = RichText.ToText(RichText.Clean("<p>First line</p><p>Second<br>line</p><table><tr><td>A1</td><td>B1</td></tr><tr><td>A2</td><td>B2</td></tr></table>"));

            Assert.Equal("First line\nSecond\nline\nA1 B1\nA2 B2", text);
        }

        [Fact]
        public void Empty_editor_output_has_no_text()
        {
            Assert.Equal(string.Empty, RichText.ToText(RichText.Clean("<p></p><p> </p><p><br></p>")));
            Assert.Equal(string.Empty, RichText.Clean(null));
        }
    }
}