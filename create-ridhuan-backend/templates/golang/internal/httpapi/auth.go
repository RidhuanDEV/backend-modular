package httpapi

import (
	"context"
)

func (s *Server) mountAuth() {
	register[RegisterInput, AuthUser](s, "auth.register", func(ctx context.Context, input *RegisterInput, _ *Actor) (Success[AuthUser], error) {
		b := input.Body
		user, err := s.Auth.Register(
			ctx,
			// @feature:audit:start
			s.policy(ctx, "auth.register"),
			// @feature:audit:end
			Credentials{Email: b.Email, Password: b.Password},
		)
		return ok(publicAuthUser(user)), err
	})
	register[CredentialsInput, Token](s, "auth.login", func(ctx context.Context, input *CredentialsInput, _ *Actor) (Success[Token], error) {
		b := input.Body
		pair, err := s.Auth.Login(
			ctx,
			// @feature:audit:start
			s.policy(ctx, "auth.login"),
			// @feature:audit:end
			b,
		)
		if err != nil {
			return Success[Token]{}, err
		}
		return ok(s.issueTokens(ctx, pair)), nil
	})
	register[RefreshInput, Token](s, "auth.refresh", func(ctx context.Context, input *RefreshInput, _ *Actor) (Success[Token], error) {
		raw, err := s.refreshTokenFrom(ctx, input.Body.RefreshToken)
		if err != nil {
			return Success[Token]{}, err
		}
		pair, err := s.Auth.Refresh(
			ctx,
			// @feature:audit:start
			s.policy(ctx, "auth.refresh"),
			// @feature:audit:end
			raw,
		)
		if err != nil {
			return Success[Token]{}, err
		}
		return ok(s.issueTokens(ctx, pair)), nil
	})
	register[RefreshInput, struct{}](s, "auth.logout", func(ctx context.Context, input *RefreshInput, _ *Actor) (Success[struct{}], error) {
		raw, err := s.refreshTokenFrom(ctx, input.Body.RefreshToken)
		if err != nil {
			return Success[struct{}]{}, err
		}
		if err = s.Auth.Logout(
			ctx,
			// @feature:audit:start
			s.policy(ctx, "auth.logout"),
			// @feature:audit:end
			raw,
		); err != nil {
			return Success[struct{}]{}, err
		}
		s.clearRefreshCookie(ctx)
		return Success[struct{}]{}, nil
	})
	register[Empty, CurrentUser](s, "auth.me", func(ctx context.Context, input *Empty, actor *Actor) (Success[CurrentUser], error) {
		user, err := s.Auth.Me(ctx, actor)
		if err != nil {
			return Success[CurrentUser]{}, err
		}
		response := CurrentUser{AuthUserResponse: publicAuthUser(user)}
		// @feature:rbac:start
		response.Permissions, err = s.Auth.PermissionNames(ctx, user.RoleID)
		// @feature:rbac:end
		return ok(response), err
	})

}
