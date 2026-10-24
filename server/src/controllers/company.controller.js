import * as service from '../services/company.service.js';
export async function captcha(req, res) {
  res.json(await service.captcha(req.params.id, req.user.id, req.body));
}
export async function lookup(req, res) {
  res.json(await service.lookup(req.params.id, req.user.id, req.body));
}
