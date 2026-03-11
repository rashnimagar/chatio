from flask import Blueprint

friends = Blueprint('friends', __name__, template_folder='templates')

#import routes to register them with the blueprint
from . import routes