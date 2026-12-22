using Microsoft.AspNetCore.Mvc;
using ModularBackend.Api.Authorization;
using ModularBackend.Api.Contracts;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;

namespace ModularBackend.Api.Controllers;

[ApiController, Route("api/auth")]
public sealed class AuthController(
    BackendService service,
    EndpointRegistry registry,
    RefreshCookies cookies
) : ControllerBase
{
    private OperationContext Context =>
        EndpointFilter.Context(HttpContext, registry.Get(HttpContext));

    [
        HttpPost("register"),
        Endpoint(EndpointId.AuthRegister),
        EndpointSummary("Register account"),
        ProducesResponseType<Success<AuthUserResult>>(201)
    ]
    public async Task<ActionResult<Success<AuthUserResult>>> Register(
        RegisterRequest input,
        CancellationToken ct
    ) =>
        StatusCode(
            201,
            new Success<AuthUserResult>(
                await service.RegisterAsync(input.Email, input.Password, Context, ct)
            )
        );

    [
        HttpPost("login"),
        Endpoint(EndpointId.AuthLogin),
        EndpointSummary("Login"),
        ProducesResponseType<Success<AuthTokensResult>>(200)
    ]
    public async Task<ActionResult<Success<AuthTokensResult>>> Login(
        LoginRequest input,
        CancellationToken ct
    ) =>
        Ok(
            new Success<AuthTokensResult>(
                cookies.Issue(
                    Response,
                    await service.LoginAsync(input.Email, input.Password, Context, ct)
                )
            )
        );

    [
        HttpPost("refresh"),
        Endpoint(EndpointId.AuthRefresh),
        EndpointSummary("Rotate refresh token"),
        ProducesResponseType<Success<AuthTokensResult>>(200)
    ]
    public async Task<ActionResult<Success<AuthTokensResult>>> Refresh(
        RefreshTokenRequest input,
        CancellationToken ct
    ) =>
        Ok(
            new Success<AuthTokensResult>(
                cookies.Issue(
                    Response,
                    await service.RefreshAsync(
                        cookies.Token(Request, input.RefreshToken),
                        Context,
                        ct
                    )
                )
            )
        );

    [
        HttpPost("logout"),
        Endpoint(EndpointId.AuthLogout),
        EndpointSummary("Revoke refresh family"),
        ProducesResponseType(204)
    ]
    public async Task<IActionResult> Logout(RefreshTokenRequest input, CancellationToken ct)
    {
        await service.LogoutAsync(cookies.Token(Request, input.RefreshToken), Context, ct);
        cookies.Clear(Response);
        return NoContent();
    }

    [
        HttpGet("me"),
        Endpoint(EndpointId.AuthMe),
        EndpointSummary("Current user"),
        ProducesResponseType<Success<CurrentUserResult>>(200)
    ]
    public async Task<ActionResult<Success<CurrentUserResult>>> Me(CancellationToken ct) =>
        Ok(
            new Success<CurrentUserResult>(
                await service.MeAsync(
                    Context.Actor?.Id ?? throw new ApiException(401, "Unauthorized"),
                    ct
                )
            )
        );
}
