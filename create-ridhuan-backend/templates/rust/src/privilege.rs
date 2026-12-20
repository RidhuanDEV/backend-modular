//! Rules for every change to access. Run them inside the transaction that
//! makes the change, in this order: `lock_access!`, the checks, the write. When
//! the write can remove a grant, compare `unheld!` from before it with `still_held!`.
//!
//! - Nobody can hand out, take away or manage a permission they do not hold.
//! - Every built-in permission keeps at least one active holder, so an
//!   administrator cannot lock everybody out.
use super::*;
use std::collections::HashSet;

pub(super) const BEYOND: Failure = Failure(
    StatusCode::FORBIDDEN,
    "You cannot grant or manage permissions you do not hold",
);
pub(super) const LOCKOUT: Failure = Failure(
    StatusCode::FORBIDDEN,
    "This change would leave nobody able to manage access",
);

pub(super) fn within(held: &HashSet<String>, wanted: &HashSet<String>) -> Result<()> {
    if wanted.is_subset(held) {
        Ok(())
    } else {
        Err(BEYOND)
    }
}

/// Access changes run one at a time. This must be the first statement: MySQL
/// takes its snapshot at the first plain read.
macro_rules! lock_access {
    ($tx:ident) => {
        sqlx::query("SELECT id FROM permissions WHERE built_in ORDER BY id FOR UPDATE")
            .fetch_all(&mut *$tx)
            .await?
    };
}
/// Built-in permissions without an active holder.
macro_rules! unheld {
    ($tx:ident) => {
        sqlx::query_scalar::<_, String>(
            "SELECT p.id FROM permissions p WHERE p.built_in AND NOT EXISTS (SELECT 1 FROM role_permissions g JOIN app_users u ON u.role_id=g.role_id WHERE g.permission_id=p.id AND u.active)",
        )
        .fetch_all(&mut *$tx)
        .await?
        .into_iter()
        .collect::<std::collections::HashSet<_>>()
    };
}
/// Refuses a change that took the last holder of a permission away.
macro_rules! still_held {
    ($tx:ident,$before:ident) => {
        if !unheld!($tx).is_subset(&$before) {
            return Err(privilege::LOCKOUT);
        }
    };
}
macro_rules! held_by_user {
    ($tx:ident,$q:ident,$user:expr) => {
        sqlx::query_scalar::<_, String>($q!(
            "SELECT g.permission_id FROM role_permissions g JOIN app_users u ON u.role_id=g.role_id WHERE u.id=$1 AND u.active",
            "SELECT g.permission_id FROM role_permissions g JOIN app_users u ON u.role_id=g.role_id WHERE u.id=? AND u.active"
        ))
        .bind($user)
        .fetch_all(&mut *$tx)
        .await?
        .into_iter()
        .collect::<std::collections::HashSet<_>>()
    };
}
macro_rules! held_by_role {
    ($tx:ident,$q:ident,$role:expr) => {
        sqlx::query_scalar::<_, String>($q!(
            "SELECT permission_id FROM role_permissions WHERE role_id=$1",
            "SELECT permission_id FROM role_permissions WHERE role_id=?"
        ))
        .bind($role)
        .fetch_all(&mut *$tx)
        .await?
        .into_iter()
        .collect::<std::collections::HashSet<_>>()
    };
}
