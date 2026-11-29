import * as service from '../services/invoice.service.js';

export async function previewXml(req, res) {
  res.json(await service.previewXml(req.user.id, req.file));
}

export async function replaceXml(req, res) {
  res.json(await service.replaceXml(req.params.id, req.user.id, req.file, req.body?.version));
}

export async function removeBill(req, res) {
  res.json(await service.removeBill(req.params.id, req.user.id));
}

export async function createConnectorSession(req, res) {
  res.status(201).json(await service.createConnectorSession(req.params.id, req.user.id));
}

export async function submitConnectorResult(req, res) {
  res.json(await service.submitConnectorResult(req.body?.token, req.body?.payload));
}
