import { adminContext } from "#server/orpc/admin-context";
import { os } from "#server/orpc/base";
import { listCategoriesForAdmin } from "./categories.service";
import { listCoursesForAdmin, restoreCourse, takeDownCourse } from "./admin-courses.service";

// The admin's calls on courses (M28, decision 0068). Each policy is the one of the same name in server/auth/policies.ts.

export const adminCourseProcedures = {
  list: os.admin.course.list.handler(async ({ context, input }) => listCoursesForAdmin({ db: context.db, input })),
  takeDown: os.admin.course.takeDown.handler(async ({ context, input }) => takeDownCourse({ ...adminContext(context), input })),
  restore: os.admin.course.restore.handler(async ({ context, input }) => restoreCourse({ ...adminContext(context), input })),
};

export const adminCategoryProcedures = {
  list: os.admin.category.list.handler(async ({ context }) => listCategoriesForAdmin({ db: context.db })),
};
