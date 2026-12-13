import { Router, type IRouter } from "express";
import healthRouter from "./health";
import projectsRouter from "./projects";
import accountRouter from "./account";
import fpgaRouter from "./fpga";
import billingRouter from "./billing";

const router: IRouter = Router();

router.use(healthRouter);
router.use(accountRouter);
router.use(billingRouter);
router.use(fpgaRouter);
router.use(projectsRouter);

export default router;
