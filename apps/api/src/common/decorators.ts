import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'gl:public';
export const READ_ONLY = 'gl:read';

/** No session needed (sign-in, health, the demo shop, the Bearer-checked job endpoint). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** A read: open to everyone when PUBLIC_DASHBOARD is on, otherwise needs sign-in. */
export const Read = () => SetMetadata(READ_ONLY, true);
export const ANY_ROLE = 'gl:any-role';
/** A change any signed-in person may make, viewers included: their own profile, password and sessions. */
export const AnyRole = () => SetMetadata(ANY_ROLE, true);
