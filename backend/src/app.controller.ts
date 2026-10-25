import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {

  @Get()
  getHome() {
    return {
      application: "Atlas Factory OS",
      version: "0.1",
      status: "Running",
    };
  }

}