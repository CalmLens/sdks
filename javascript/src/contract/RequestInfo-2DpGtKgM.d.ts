import "./Permissions-D840uN5r.js";
import "zod";
interface RequestErrorCode {
  getId(): string;
  getDefaultMessage(): string | undefined;
  is(error: any): error is any;
  getStatus(): number | undefined;
}
export { RequestErrorCode as t };