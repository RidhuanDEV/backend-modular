package httpapi

func (s *Server) mount() {
	s.mountSystem()
	// @feature:auth:start
	s.mountAuth()
	s.mountUsers()
	// @feature:auth:end
	// @feature:rbac:start
	s.mountRoles()
	s.mountPermissions()
	// @feature:rbac:end
	// @feature:uploads:start
	s.mountUploads()
	// @feature:uploads:end
	// @feature:notifications:start
	s.mountNotifications()
	// @feature:notifications:end
}
