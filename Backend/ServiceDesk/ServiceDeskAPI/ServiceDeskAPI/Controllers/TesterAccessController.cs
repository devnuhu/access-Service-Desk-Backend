using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ServiceDeskAPI.Application.DTOs;
using ServiceDeskAPI.Application.Interfaces;
using ServiceDeskAPI.Infrastructure.Identity;
using ServiceDeskAPI.Infrastructure.Testers;

namespace ServiceDeskAPI.Controllers
{
    /// <summary>
    /// The staging tester role switcher. The Super Admin sets a person up and ticks the roles (case worker or head of any unit, Head of
    /// Department, Department Admin). The tester then switches from the header on their own account. After a switch the web app calls
    /// POST /api/auth/refresh so the token carries the new roles. Works only where TesterAccess:Enabled is true (never in Production).
    /// </summary>
    [ApiController]
    [Route("api/tester-access")]
    [Authorize]
    [Produces("application/json")]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public class TesterAccessController : ControllerBase
    {
        private readonly ITesterAccessService _testers;

        public TesterAccessController(ITesterAccessService testers) => _testers = testers;

        private Guid Me() => Guid.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

        private ObjectResult Fail(int status, string message) => StatusCode(status, new ApiError(message));

        /// <summary>Every role a Super Admin can tick: per active department and unit.</summary>
        [HttpGet("options")]
        [Authorize(Policy = Policies.SuperAdminOnly)]
        [ProducesResponseType(typeof(List<TesterOptionDto>), StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<ActionResult<List<TesterOptionDto>>> Options() => Ok(await _testers.OptionsAsync());

        /// <summary>The people set up as testers, with their ticked roles and what they act as now.</summary>
        [HttpGet]
        [Authorize(Policy = Policies.SuperAdminOnly)]
        [ProducesResponseType(typeof(List<TesterDto>), StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<ActionResult<List<TesterDto>>> List() => Ok(await _testers.ListAsync());

        /// <summary>Sets a person up as a tester, or changes their ticked roles. 409: the switcher is not on here. 400: not allowed (Super Admin, already works in a unit).</summary>
        [HttpPut]
        [Authorize(Policy = Policies.SuperAdminOnly)]
        [ProducesResponseType(typeof(TesterDto), StatusCodes.Status200OK)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status400BadRequest)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status404NotFound)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status409Conflict)]
        public async Task<ActionResult<TesterDto>> Save([FromBody] SaveTesterRequest request)
        {
            var result = await _testers.SaveAsync(request, Me());
            return result.Success && result.Data != null ? Ok(result.Data) : Fail(result.Status, result.Message);
        }

        /// <summary>Removes a tester. Their place in the units goes back to normal first.</summary>
        [HttpDelete("{userId:guid}")]
        [Authorize(Policy = Policies.SuperAdminOnly)]
        [ProducesResponseType(typeof(MessageDto), StatusCodes.Status200OK)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status404NotFound)]
        public async Task<ActionResult<MessageDto>> Remove(Guid userId)
        {
            var result = await _testers.DisableAsync(userId, Me());
            return result.Success ? Ok(new MessageDto(result.Message)) : Fail(result.Status, result.Message);
        }

        /// <summary>For the header: is the switcher on here, is this person a tester, and what can they switch to.</summary>
        [HttpGet("me")]
        [ProducesResponseType(typeof(TesterMeDto), StatusCodes.Status200OK)]
        public async Task<ActionResult<TesterMeDto>> MyState() => Ok(await _testers.MeAsync(Me()));

        /// <summary>Switches the signed-in tester to "own" or a ticked role. The web app then calls POST /api/auth/refresh.</summary>
        [HttpPost("switch")]
        [ProducesResponseType(typeof(TesterMeDto), StatusCodes.Status200OK)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status400BadRequest)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status403Forbidden)]
        [ProducesResponseType(typeof(ApiError), StatusCodes.Status409Conflict)]
        public async Task<ActionResult<TesterMeDto>> Switch([FromBody] SwitchTesterRequest request)
        {
            var result = await _testers.SwitchAsync(Me(), request.Key);
            return result.Success && result.Data != null ? Ok(result.Data) : Fail(result.Status, result.Message);
        }
    }
}