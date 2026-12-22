package com.example.backend.auth;

import com.example.backend.platform.endpoint.*;
import com.example.backend.platform.http.Api;
import com.example.backend.platform.security.Access;
import com.example.backend.users.UserDto;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
  private final AuthService service;
  private final Access access;
  private final RefreshCookies cookies;

  public AuthController(AuthService service, Access access, RefreshCookies cookies) {
    this.service = service;
    this.access = access;
    this.cookies = cookies;
  }

  @PostMapping("/register")
  @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
  @Operation(summary = "Register account")
  @EndpointPolicy(EndpointId.AUTH_REGISTER)
  public Api.Success<UserDto.Safe> register(@Valid @RequestBody AuthDto.Register input) {
    return Api.Success.of(service.register(input));
  }

  @PostMapping("/login")
  @Operation(summary = "Login")
  @EndpointPolicy(EndpointId.AUTH_LOGIN)
  public Api.Success<AuthDto.TokenResponse> login(
      @Valid @RequestBody AuthDto.Login input, HttpServletResponse response) {
    return Api.Success.of(cookies.issue(response, service.login(input)));
  }

  @PostMapping("/refresh")
  @Operation(summary = "Rotate refresh token")
  @EndpointPolicy(EndpointId.AUTH_REFRESH)
  public Api.Success<AuthDto.TokenResponse> refresh(
      @Valid @RequestBody AuthDto.RefreshRequest input,
      HttpServletRequest request,
      HttpServletResponse response) {
    var token = new AuthDto.Refresh(cookies.token(request, input.refreshToken()));
    return Api.Success.of(cookies.issue(response, service.refresh(token)));
  }

  @PostMapping("/logout")
  @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
  @Operation(summary = "Revoke refresh family")
  @EndpointPolicy(EndpointId.AUTH_LOGOUT)
  public void logout(
      @Valid @RequestBody AuthDto.RefreshRequest input,
      HttpServletRequest request,
      HttpServletResponse response) {
    service.logout(new AuthDto.Refresh(cookies.token(request, input.refreshToken())));
    cookies.clear(response);
  }

  @GetMapping("/me")
  @Operation(summary = "Current user")
  @EndpointPolicy(EndpointId.AUTH_ME)
  public Api.Success<UserDto.Current> me() {
    var user = access.active(access.actor());
    return Api.Success.of(
        new UserDto.Current(
            user.id,
            user.email,
            // @feature:rbac:start
            user.roleId,
            access.rolePermissions(user.roleId).stream().sorted().toList(),
            // @feature:rbac:end
            user.createdAt,
            user.updatedAt));
  }
}
